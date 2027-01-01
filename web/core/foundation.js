// ── Lazy-load XLSX ──────────────────────────────────────────
// The xlsx library is ~1.5 MB and we don't want to ship it to every user on
// every page load — only ~10% of users (admins/storekeepers exporting reports)
// ever touch it. ensureXlsx() injects the <script> on first call, returns
// immediately on subsequent calls. Every export* function awaits this before
// touching the global XLSX object.
let _xlsxLoadPromise = null;
function ensureXlsx() {
  if (typeof XLSX !== 'undefined') return Promise.resolve();
  if (_xlsxLoadPromise) return _xlsxLoadPromise;
  _xlsxLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
    s.onload  = () => resolve();
    s.onerror = () => { _xlsxLoadPromise = null; reject(new Error('Failed to load Excel library — check your connection and try again.')); };
    document.head.appendChild(s);
  });
  return _xlsxLoadPromise;
}

const STAGES = ['CTP Plate Making','Printing','Coatings','Die Cutting','Sorting','Pasting','Ready to Deliver','Delivered'];
// Printing-only "Nx" multiplier encoding: a pass qty string can be a plain
// number ("1200") or "1200x3" meaning that qty was printed 3 times instead
// of the operator adding 3 separate pass rows. base = the entered number,
// mult = repeat count (1 when absent), total = base*mult (physical sheets
// actually produced). Every other stage's qty strings never contain "x",
// so this is a safe drop-in wherever a printed_sheets_qty qty gets parsed.
function parseQtyMult(raw) {
  const s = String(raw || '').trim();
  const m = /^(-?[\d.]+)\s*[xX]\s*(\d+)$/.exec(s);
  if (m) {
    const base = parseFloat(m[1]);
    const mult = parseInt(m[2], 10);
    if (Number.isFinite(base) && Number.isFinite(mult) && mult > 0) return { base, mult, total: base * mult };
  }
  const base = parseFloat(s.replace(/[^0-9.\-]/g, ''));
  const n = Number.isFinite(base) ? base : 0;
  return { base: n, mult: 1, total: n };
}
const SHORT  = ['CTP','Print','Coat','Die Cut','Sort','Paste','Ready','Delivered'];
// Operator roles — admin assigns by role name. Coatings and Embellishments
// share stage_index 2 but cover different finish kinds, so an operator gets
// queued only on jobs that need work matching their role. Mirrors server.
const ROLES = [
  { id: 'ctp',       label: 'CTP Plate Making', stage_index: 0 },
  { id: 'print',     label: 'Printing',         stage_index: 1 },
  { id: 'coatings',  label: 'Coatings',         stage_index: 2, finishes: ['UV','Spot UV','Varnish','Lacquer','Water Base','Lamination','Dripup','Color Seal'] },
  { id: 'embellish', label: 'Embellishments',   stage_index: 2, finishes: ['Emboss','Cylinder Emboss','Hot Foiling'] },
  // A printing machine with an inline coater (owner, 2026-12-28) - Lacquer only, ticked on its Printing entry. Mirrors server.
  { id: 'lacquer',   label: 'Inline Lacquer',   stage_index: 2, finishes: ['Lacquer'] },
  { id: 'diecut',    label: 'Die Cutting',      stage_index: 3 },
  { id: 'break',     label: 'Sorting',          stage_index: 4 },
  { id: 'paste',     label: 'Pasting',          stage_index: 5 },
  { id: 'storage',   label: 'Ready to Deliver',  stage_index: 6 },
  // Dispatch apart from Ready to Deliver (owner, 2026-12-23) - same stage, two stations. Mirrors server.
  { id: 'dispatch',  label: 'Dispatch',          stage_index: 6 },
  // No stage — a Paper Cutting PIN opens the pending offcut issuance list.
  { id: 'papercut',  label: 'Paper Cutting',     stage_index: null },
  // Information only (owner, 2026-10-26): who does these jobs. No stage, no
  // Station sign-in; an entry with only these roles needs no PIN.
  { id: 'breaking',  label: 'Breaking',          stage_index: null, info: true },
  { id: 'driver',    label: 'Driver',            stage_index: null, info: true },
  { id: 'loader',    label: 'Loader',            stage_index: null, info: true },
];
function roleById(id) { return ROLES.find(r => r.id === id); }
// Line Clearance Log (owner, 2026-11-11) - the two paper forms, word for word. Mirrors server LC_FORMS.
const LC_FORMS = {
  A: { title: 'CTP · Printing · Coating', titleUr: 'سی ٹی پی · پرنٹنگ · کوٹنگ', doc: 'PRD/LC/044-A', sections: [
    { name: 'CTP', ur: 'سی ٹی پی', color: '#dbeafe', points: [
      [1, 'Previous job plates & files removed from CTP', 'پچھلی جاب کی پلیٹیں اور فائلیں ہٹا دیں'],
      [2, 'Correct artwork file / version approved', 'درست آرٹ ورک فائل / ورژن منظور شدہ'],
      [3, 'Plate size, type & thickness verified', 'پلیٹ کا سائز، قسم اور موٹائی چیک کی'],
      [4, 'Plate output checked; job no. marked', 'پلیٹ آؤٹ پٹ چیک کی، جاب نمبر لکھا']] },
    { name: 'Printing', ur: 'پرنٹنگ', color: '#fef3c7', points: [
      [5, 'Previous boards removed; Half Good on yellow pallet', 'پچھلا بورڈ ہٹایا، ہاف گڈ پیلی پیلٹ پر'],
      [6, 'Previous plates removed; correct plates fitted', 'پچھلی پلیٹیں ہٹا کر درست پلیٹیں لگائیں'],
      [7, 'Ink units cleaned; correct colours loaded', 'سیاہی یونٹ صاف، درست رنگ لوڈ کیے'],
      [8, 'New job card & approved sample at machine', 'نیا جاب کارڈ اور منظور شدہ نمونہ موجود']] },
    { name: 'Coating', ur: 'کوٹنگ', color: '#dcfce7', points: [
      [9, 'Previous coating cleaned; tank & roller washed', 'پچھلی کوٹنگ صاف، ٹینک اور رولر دھوئے'],
      [10, 'Correct coating type & plate / blanket verified', 'درست کوٹنگ، پلیٹ / بلینکٹ چیک کیا']] },
  ] },
  B: { title: 'Die Cutting · Breaking · Sorting · Folder Gluer · FG Dispatch', titleUr: 'ڈائی کٹنگ · بریکنگ · سورٹنگ · فولڈر گلوئر · تیار مال ڈسپیچ', doc: 'PRD/LC/044-B', sections: [
    { name: 'Die Cutting', ur: 'ڈائی کٹنگ', color: '#dbeafe', points: [
      [1, 'Previous boards, cut sheets & waste removed', 'پچھلے بورڈ، کٹ شیٹس اور ضائع مال ہٹایا'],
      [2, 'Previous die removed; correct die & rules fitted', 'پچھلی ڈائی ہٹا کر درست ڈائی لگائی']] },
    { name: 'Breaking', ur: 'بریکنگ', color: '#fef3c7', points: [
      [3, 'Previous pieces & scrap removed from breaking', 'پچھلے پیس اور لکڑا بریکنگ سے ہٹایا'],
      [4, 'Breaking tool matched; first piece clean edges', 'بریکنگ ٹول درست، پہلا پیس صاف کنارے']] },
    { name: 'Sorting', ur: 'سورٹنگ', color: '#dcfce7', points: [
      [5, 'Previous pieces & rejects removed from table', 'پچھلے پیس اور ریجیکٹ میز سے ہٹائے'],
      [6, 'Sample & reject criteria shown; rejects separated', 'نمونہ اور ریجیکٹ معیار موجود، ریجیکٹ الگ']] },
    { name: 'Folder Gluer', ur: 'فولڈر گلوئر', color: '#fce7f3', points: [
      [7, 'Previous boxes & waste removed; glue unit cleaned', 'پچھلے ڈبے اور مال ہٹایا، گلو یونٹ صاف'],
      [8, 'Correct blanks verified against job card', 'درست بلینکس جاب کارڈ سے چیک کیے'],
      [9, 'Correct glue, belts & settings verified', 'درست گلو، بیلٹس اور سیٹنگز چیک کیں']] },
    { name: 'FG Dispatch', ur: 'تیار مال ڈسپیچ', color: '#ede9fe', points: [
      [10, 'Previous job goods & labels cleared from area', 'پچھلی جاب کا مال اور لیبل ہٹائے'],
      [11, 'Packing, labels & qty verified vs job card', 'پیکنگ، لیبل اور مقدار جاب کارڈ سے ملائی'],
      [12, 'QA released; Half Good kept on yellow pallet', 'QA منظوری، ہاف گڈ پیلی پیلٹ پر الگ']] },
  ] },
};
const LC_NOTE = 'New job must NOT start until the line is cleared and signed by operator and QC.';
const LC_NOTE_UR = 'لائن کلیئرنس اور دستخط کے بغیر نئی جاب شروع نہ کریں۔';
// Point numbers of the chosen sections of an entry.
function lcPointNums(form, sections) {
  const f = LC_FORMS[form];
  return f ? f.sections.filter(x => (sections || []).includes(x.name)).flatMap(x => x.points.map(pt => pt[0])) : [];
}
function lcAllNums(form) { const f = LC_FORMS[form]; return f ? f.sections.flatMap(x => x.points.map(pt => pt[0])) : []; }
const LC_SEC_STRONG = { '#dbeafe': '#3b82f6', '#fef3c7': '#f59e0b', '#dcfce7': '#16a34a', '#fce7f3': '#db2777', '#ede9fe': '#7c3aed' };
function lcSectionOf(form, n) { const f = LC_FORMS[form]; return f ? f.sections.find(x => x.points.some(pt => pt[0] === n)) : null; }
// E-1068 for a job in the app; a manual job (number starting with 4, not in the app) as typed.
function lcJobNo(v) {
  const t = String(v == null ? '' : v).trim();
  const m = t.match(/\d+/);
  if (!m || m[0].startsWith('4')) return t;
  return 'E-' + m[0];
}
function lcWaste(v) { return v == null || v === '' ? '' : (+(+v).toFixed(2)).toLocaleString(); }
function lcMissing(e) { return lcPointNums(e.form, e.sections).filter(n => !(e.points || {})[n]); }
// A machine's roles (Users -> Operators) -> its sections on the log (owner, 2026-11-11).
const LC_ROLE_SECTION = { ctp: ['A', 'CTP'], print: ['A', 'Printing'], coatings: ['A', 'Coating'], embellish: ['A', 'Coating'],
  diecut: ['B', 'Die Cutting'], breaking: ['B', 'Breaking'], break: ['B', 'Sorting'], paste: ['B', 'Folder Gluer'], storage: ['B', 'FG Dispatch'] };
function lcSectionsForRoles(roles) {
  const hits = (roles || []).map(r => LC_ROLE_SECTION[r]).filter(Boolean);
  if (!hits.length) return null;
  const form = ['A', 'B'].sort((a, b) => hits.filter(h => h[0] === b).length - hits.filter(h => h[0] === a).length)[0];
  const names = new Set(hits.filter(h => h[0] === form).map(h => h[1]));
  return { form, sections: LC_FORMS[form].sections.map(x => x.name).filter(n => names.has(n)) };
}
function infoOnlyRoles(ids) { return Array.isArray(ids) && ids.length > 0 && ids.every(id => (roleById(id) || {}).info); }
function rolesOfOperator(o) {
  if (Array.isArray(o.roles) && o.roles.length) return o.roles;
  // Legacy back-compat: derive from stage_indices (defaults to 'coatings'
  // for stage 2; admin can edit to add 'embellish' afterwards).
  const idxs = (Array.isArray(o.stage_indices) && o.stage_indices.length) ? o.stage_indices : [o.stage_index];
  return ROLES.filter(r => r.id !== 'embellish' && idxs.includes(r.stage_index)).map(r => r.id);
}
// Stage 6's two stations (owner, 2026-12-23): Ready to Deliver writes the Ready cartons qty; Dispatch has the tabs and
// records the deliveries. A machine with both roles does both (the Dispatch Incharge as he was).
function stationIsDispatch() {
  return !!stationOperator && !stationOperator.is_manager && !stationOperator.viaJobCard
    && stationOperator.stage_index === STAGES.length - 2 && rolesOfOperator(stationOperator).includes('dispatch');
}
function stationWritesReady() { return !stationIsDispatch() || rolesOfOperator(stationOperator).includes('storage'); }
function allowedFinishesForOperator(o) {
  const set = new Set();
  for (const id of rolesOfOperator(o)) {
    const r = roleById(id);
    if (r && r.finishes) r.finishes.forEach(f => set.add(f));
  }
  return set;
}
function jobCoatingsState(j, allowedSet) {
  const planned = Array.isArray(j.coatings) ? j.coatings : [];
  const allDone = Array.isArray(j.coatings_done) ? j.coatings_done : [];
  // Staleness check: if the Coatings stage (index 2) was re-entered AFTER
  // a coating was marked done, that entry is from a prior pass and should
  // not count toward "done" for the station queue — otherwise reversing
  // the stage and trying to redo coatings shows "nothing waiting".
  // Only while the job is AT Coatings (owner, 2026-11-30, E-1592): once it moved on, stages[2] carries the time it
  // LEFT Coatings, so every coating done there looked older than it and was listed as missing (the ENTRY warning
  // said "UV, Emboss" with UV done).
  const stageRec = (j.stage_index || 0) === 2 ? (j.stages && j.stages[2]) : null;
  let stageMs = 0;
  // Prefer the unambiguous UTC instant (`at`) the server now stamps —
  // parsing the wall-clock byline is timezone-dependent and diverges
  // between the browser (PKT) and the server (UTC), which used to leave a
  // job stuck at Coatings. Fall back to the byline only for legacy rows.
  if (stageRec && stageRec.at) {
    const t = new Date(stageRec.at).getTime();
    if (isFinite(t)) stageMs = t;
  } else if (stageRec && stageRec.time) {
    const m = String(stageRec.time).match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
    if (m) {
      const t = new Date(+m[3], +m[2]-1, +m[1], +(m[4]||0), +(m[5]||0)).getTime();
      if (isFinite(t)) stageMs = t;
    }
  }
  const doneEntries = stageMs
    ? allDone.filter(d => d && (new Date(d.done_at).getTime() || 0) >= stageMs)
    : allDone;
  const doneKinds = doneEntries.map(d => d && d.kind).filter(Boolean);
  const pending = planned.filter(c => !doneKinds.includes(c));
  const pendingForMe = allowedSet ? pending.filter(c => allowedSet.has(c)) : pending;
  return { planned, done: doneEntries, pending, pendingForMe };
}
const PAPERS  = ['bleach board','duplex board','art card','art paper','offset paper','half white paper'];
// Fallback list — used only until printingMachines loads from the server.
// The Job Card Machine dropdown normally pulls from Users → Operators
// (any active operator with the 'printing' role).
const MACHINES = ['SORM-Z','SORM','SM-74','CD-102','GTO','SM-52'];
let printingMachines = null; // cached list of active printing-role machines
const COATING_OPTS = ['UV','Spot UV','Varnish','Lacquer','Water Base','Lamination','Emboss','Color Seal','Dripup','Cylinder Emboss','Hot Foiling'];
// Coatings printed on the physical job card, in paper-card order (two rows)
const PRINT_COATINGS_ROW1 = ['UV','Spot UV','Varnish','Lacquer','Lamination'];
const PRINT_COATINGS_ROW2 = ['Emboss','Color Seal','Dripup','Cylinder Emboss','Hot Foiling'];
const PAPER_TYPES = ['bleach board','duplex board','art card','art paper','offset paper','off-white'];

// Packet conventions:
//   Cards  → 1 Packet = 100 sheets (Bleach Board, Duplex Board, Art Card)
//   Papers → 1 Ream   = 500 sheets (Art Paper, Off-White, Offset Paper, and
//            any other "... paper" - Flying Paper, Local Paper; owner, 2026-10-23)
// The DB always stores sheets — packets/reams are just a friendlier input
// unit at the form layer.
const PAPER_TYPES_REAM = new Set(['art paper', 'off-white', 'offset paper']);
// Case-insensitive lookup so legacy jobs whose paper_type was saved in
// mixed case still resolve to the right packet size after the v2026-07-13
// lowercase migration.
function isReamPaper(paperType) { const t = String(paperType || '').toLowerCase().trim(); return PAPER_TYPES_REAM.has(t) || /\bpaper\b/.test(t); }
function packetSize(paperType)  { return isReamPaper(paperType) ? 500 : 100; }
function packetUnitLabel(paperType) { return isReamPaper(paperType) ? 'Reams' : 'Packets'; }
// Patti (owner, 2026-12-12): an offcut item of PAPER is Patti - the old offcut system, kept for paper (art paper is
// hard to count) and in the PM's hands. Board offcut is the OFFCUT tag from the Offcut / Returns queue.
// The server marks it (is_patti; on ledger rows item_is_patti): every old offcut item is Patti except one that really
// came off a job (owner, 2026-12-12).
function isPattiItem(it) {
  if (!it) return false;
  if (it.is_patti !== undefined) return !!it.is_patti;
  if (it.item_is_patti !== undefined) return !!it.item_is_patti;
  return !!(it.is_offcut && isReamPaper(it.paper_type));
}
function offcutWordOf(it) { return isPattiItem(it) ? 'PATTI' : 'OFFCUT'; }
const PATTI_TAG_HTML = '<span style="display:inline-block;background:#fef3c7;color:#92400e;box-shadow:inset 0 0 0 1px #fcd34d;font-size:9px;padding:1px 5px;border-radius:6px;margin-left:6px;font-weight:700;">PATTI</span>';
// A job's paper type for the reports: the linked item, else the job's own
// paper fields, else a single ticked Paper Type on the job card. '' if none.
function jobPaperTypeForReports(j, invItem) {
  const ticked = (j && j.particulars && Array.isArray(j.particulars.paper_types)) ? j.particulars.paper_types.filter(Boolean) : [];
  return (j && (j.paper_resolved || j.paper)) || (invItem && invItem.paper_type) || (ticked.length === 1 ? ticked[0] : '') || '';
}
// Sheets per packet for a job in the reports. With no paper type on file
// (e.g. its paper item was erased by the old delete - E-344 & co.), Labels
// and Leaflets are printed on ream paper (500), boxes on board (100) - the
// old fallback put every unknown job at 100, so September's label sheets
// read as 205 pkts instead of 116.6 (owner, 2026-10-02).
function jobPacketSizeForReports(j, ptype) {
  if (ptype) return packetSize(ptype);
  return ['labels', 'leaflets'].includes(saleReportTabFor(j)) ? 500 : 100;
}

// Priority naming: form uses Normal / Urgent / Most Urgent. Old job rows
// in the DB may still have Low / Medium / High — this maps them to the
// new names so display stays consistent without a data migration.
// Priority is now a two-level scheme: Normal (default, no strip) and Urgent
// (red strip + red badge). Legacy values map in so old jobs keep working:
//   Low / Medium    → Normal
//   High / Most Urgent → Urgent
// In the PRINT layout, the old CSS rules for pc-prio-most-urgent stay
// (in case any job still has that exact value), but the form/dropdown
// only offers Normal and Urgent going forward.
const PRIORITY_LEVELS = ['Normal', 'Urgent'];
function normalizePriority(p) {
  if (p === 'Low')         return 'Normal';
  if (p === 'Medium')      return 'Normal';
  if (p === 'High')        return 'Urgent';
  if (p === 'Most Urgent') return 'Urgent';
  return PRIORITY_LEVELS.includes(p) ? p : 'Normal';
}

// Particulars table — every row of the paper card's bottom section.
// 'data' rows have Details/Quantity/Name/Signature inputs.
// Specials handle the multi-checkbox rows that span those 4 columns.
const PARTICULARS_ROWS = [
  { key: 'artworks_matter_approval', label: 'Artworks & Matter Approval' },
  { key: 'shade_card',               label: 'Shade Card' },
  { key: 'plates',                   label: 'Plates' },
  { key: 'no_of_colors',             label: 'No. of Colors' },
  { key: 'printed_sheets_qty',       label: 'Printed Sheets Qty' },
  { key: 'printed_waste_sheets',     label: 'Printed Waste Sheets' },
  // Coating Sheets is a direct admin/station entry — no formula. Reports
  // read this value rather than computing printed − waste.
  { key: 'coating_sheets_qty',       label: 'Coating Sheets Qty' },
  // Renamed from "U.V Waste Sheets" — DB key kept as uv_waste_sheets so
  // existing job rows still match. Only the display label changed.
  { key: 'uv_waste_sheets',          label: 'Coating Waste Sheets' },
  { key: 'die_cutting_sheets',       label: 'Die Cutting Sheets' },
  { key: 'die_cutting_waste',        label: 'Die Cutting Waste' },
  { key: 'sorted_cartons_qty',       label: 'Sorted Cartons Qty' },
  { key: 'sorted_cartons_waste',     label: 'Sorted Cartons Waste' },
  { key: 'pasted_cartons_qty',       label: 'Pasted Cartons Qty' },
  { key: 'pasting_waste_qty',        label: 'Pasting Waste Qty' },
  { key: 'delivered_cartons_qty',    label: 'Ready to Delivery Qty' },
];
// The machine(s) that actually printed a job, from its Printed Sheets Qty
// row (Station and job-card entries both land there), in the order they
// printed; [] until printing is recorded. The PM's Machine Name is only the
// plan - the job can end up printed on another press (owner, 2026-10-22).
function printedOnMachines(j) {
  const row = j && j.particulars && j.particulars.printed_sheets_qty;
  const list = [];
  const add = m => { m = String(m || '').trim(); if (m && !list.includes(m)) list.push(m); };
  if (row && Array.isArray(row.entries) && row.entries.length) row.entries.forEach(e => add(e && e.machine));
  else if (row && row.name) String(row.name).split('|').forEach(add);
  return list;
}
// The machine(s) a stage's work was done on, from its Qty row's entries (Coatings: its finishes too), in the order they
// were done - each Station sees the one before it (owner, 2026-12-23).
function stageMachinesOf(j, s) {
  if (s === 1) return printedOnMachines(j);
  const rows = { 2: ['coating_sheets_qty', 'embellish_sheets_qty'], 3: ['die_cutting_sheets'], 4: ['sorted_cartons_qty'], 5: ['pasted_cartons_qty'] }[s] || [];
  const list = [];
  const add = m => { m = String(m || '').trim(); if (m && !list.includes(m)) list.push(m); };
  const p = (j && j.particulars) || {};
  rows.forEach(k => { const row = p[k]; if (row && Array.isArray(row.entries)) row.entries.forEach(e => add(e && e.machine)); });
  if (s === 2 && j && Array.isArray(j.coatings_done)) j.coatings_done.forEach(d => add(d && d.machine));
  return list;
}
// The Station's job details: the printing machine (the PM's plan, and the one it was printed on if another), and at
// Die Cutting on the machine of the stage before it - the nearest earlier stage that recorded one.
function stationMachineCells(j, stIdx) {
  const cell = (label, val, title) => `<div class="station-info-item"${title ? ` title="${esc(title)}"` : ''}><span class="sii-label">${label}</span><span class="sii-val">${val ? esc(val) : '—'}</span></div>`;
  const planned = String(j.machine || '').trim();
  const printed = stageMachinesOf(j, 1);
  const other = printed.filter(m => plateNormTxt(m) !== plateNormTxt(planned));
  let out = (stIdx <= 1 || !printed.length)
    ? cell('Machine', planned + (other.length ? ' → ' + other.join(' + ') : ''), other.length ? 'Planned ' + planned + ', printed on ' + other.join(' + ') : '')
    : cell('Printed on', printed.join(' + '), planned && other.length ? 'Planned: ' + planned : '');
  for (let s = stIdx - 1; s >= 2; s--) {
    const ms = stageMachinesOf(j, s);
    if (ms.length) { out += cell(esc(STAGES[s] || 'Stage ' + s) + ' on', ms.join(' + ')); break; }
  }
  return out;
}
function plateNormTxt(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
// What the job card's Machine Name shows: the PM's (or the duplicated job's) machine - an entry never changes it
// (owner, 2026-12-28). None written: where it was printed.
function jobCardMachineText(j) {
  return String((j && j.machine) || '').trim() || printedOnMachines(j).join(' + ');
}
// The printing machines it was printed on other than the planned one - only real printing machines (not a QC / manager
// PIN or the job card that wrote the sheets).
function printedOnElsewhere(j) {
  const planned = plateNormTxt(j && j.machine);
  const known = (typeof printingMachines !== 'undefined' && Array.isArray(printingMachines) && printingMachines.length ? printingMachines : MACHINES).map(plateNormTxt);
  return printedOnMachines(j).filter(m => plateNormTxt(m) !== planned && known.includes(plateNormTxt(m)));
}
// Every coating gets its own Sheets / Waste rows on the job card (owner, 2026-12-23: "if its uc, spot uv, emboss so
// all these 3 will have their own rows" - UV and Spot UV shared one row, so a missed Spot UV could not be entered
// after). Saved where they always were - one sheets row and one waste row per section, which every report adds up -
// with each entry marked with its coating (entries[].finish); the card, the print and the Station show one row each.
const EMBELLISH_SHEETS_KEY = 'embellish_sheets_qty';
const EMBELLISH_WASTE_KEY  = 'embellish_waste_sheets';
const COAT_SECTIONS = [
  { role: 'coatings',  sheets: 'coating_sheets_qty',   waste: 'uv_waste_sheets',     generic: 'Coating' },
  { role: 'embellish', sheets: EMBELLISH_SHEETS_KEY,   waste: EMBELLISH_WASTE_KEY,   generic: 'Embellishment' },
];
const coatSectionOf = finish => COAT_SECTIONS.find(x => roleById(x.role).finishes.includes(finish)) || null;
// A coating's own row key ("coating_sheets_qty__spot_uv") - on screen only, never saved.
const COAT_ROW_INFO = {};
const coatRowKey = (base, finish) => base + '__' + finish.toLowerCase().replace(/[^a-z0-9]+/g, '_');
COAT_SECTIONS.forEach(sec => roleById(sec.role).finishes.forEach(fin => [sec.sheets, sec.waste].forEach(base => {
  COAT_ROW_INFO[coatRowKey(base, fin)] = { base, finish: fin, sec };
})));
const coatRowBase = key => (COAT_ROW_INFO[key] ? COAT_ROW_INFO[key].base : key);
const coatEntriesOf = row => (row && Array.isArray(row.entries) ? row.entries : []);
// A section's coatings on a job: the planned ones, and any with sheets or waste recorded though no longer planned.
function coatSectionFinishes(job, sec) {
  if (job && job._coatFin) return job._coatFin[sec.role] || [];
  const planned = Array.isArray(job && job.coatings) ? job.coatings : [];
  const p = (job && job.particulars) || {};
  const done = new Set();
  [sec.sheets, sec.waste].forEach(k => {
    if (p[k] && p[k].finish && String(p[k].quantity || '').trim()) done.add(p[k].finish);
    coatEntriesOf(p[k]).forEach(e => { if (e && e.finish && String(e.qty == null ? '' : e.qty).trim()) done.add(e.finish); });
  });
  return roleById(sec.role).finishes.filter(x => planned.includes(x) || done.has(x));
}
// Which coating each entry of a sheets / waste row is. Entries saved before the mark: the coating recorded on the same
// machine (that day first), in the order they were done; nothing recorded there - the section's first coating.
function coatEntryFinishes(job, sec, key) {
  const fins = coatSectionFinishes(job, sec);
  const p = (job && job.particulars) || {};
  const list = coatEntriesOf(p[key]);
  if (fins.length < 2) return list.map(() => fins[0] || '');
  const low = v => String(v || '').trim().toLowerCase();
  const day = v => { const d = new Date(v); return isFinite(d.getTime()) ? d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') : ''; };
  const done = (Array.isArray(job.coatings_done) ? job.coatings_done : []).filter(d => d && fins.includes(d.kind))
    .map(d => ({ kind: d.kind, machine: low(d.machine), day: day(d.done_at) }));
  const top = key === sec.sheets ? null : coatEntriesOf(p[sec.sheets]), topFins = top ? coatEntryFinishes(job, sec, sec.sheets) : [];
  const seen = {};
  return list.map((e, i) => {
    if (!e) return fins[0];
    if (fins.includes(e.finish)) return e.finish;
    // A waste entry saved beside its sheets entry is the same coating.
    if (top && top[i] && low(top[i].machine) === low(e.machine) && String(top[i].date || '') === String(e.date || '')) return topFins[i];
    const m = low(e.machine), dt = String(e.date || '').slice(0, 10);
    const onM = done.filter(d => d.machine === m), sameDay = onM.filter(d => d.day === dt);
    if (sameDay.length) { const k = m + '|' + dt, n = seen[k] = (seen[k] || 0) + 1; return sameDay[Math.min(n, sameDay.length) - 1].kind; }
    if (onM.length) return (onM.find(d => d.day >= dt) || onM[onM.length - 1]).kind;
    return fins[0];
  });
}
const coatIsoToDmy = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const coatDmyToIso = dmy => { const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(dmy || '').trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
// A row's Details / Quantity / Name / Signature from its entries - the same rule as the server's job card save.
function coatFlatOf(entries, details) {
  const uniq = part => [...new Set(entries.map(e => String((e && e[part]) || '').trim()).filter(Boolean))].join(' | ');
  return {
    details: [...new Set(entries.map(e => coatIsoToDmy(e && e.date)).filter(Boolean))].join(' | ') || details || '',
    quantity: entries.map(e => (e && e.qty) || '').filter(q => q !== '').join(' | '),
    name: uniq('machine'), signature: uniq('operator'),
  };
}
// The job's particulars with each section of 2+ coatings split into a row per coating.
function coatSplitParticulars(job) {
  const p = (job && job.particulars) || {};
  let out = p;
  COAT_SECTIONS.forEach(sec => {
    const fins = coatSectionFinishes(job, sec);
    if (fins.length < 2) return;
    if (out === p) out = { ...p };
    [sec.sheets, sec.waste].forEach(base => {
      const row = p[base], list = coatEntriesOf(row);
      delete out[base];
      if (!row) return;
      if (!list.length && !['quantity', 'name', 'signature'].some(c => String(row[c] || '').trim())) return;   // emptied
      if (!list.length) { out[coatRowKey(base, fins.includes(row.finish) ? row.finish : fins[0])] = row; return; }
      const of = coatEntryFinishes(job, sec, base);
      fins.forEach(fin => {
        const mine = list.filter((e, i) => of[i] === fin);
        if (mine.length) out[coatRowKey(base, fin)] = { ...coatFlatOf(mine, row.details), entries: mine };
      });
    });
  });
  return out;
}
// The other way, on a job card save. rows: { rowKey: { was, now } } - each coating row's four boxes as they were drawn
// and as they are (now null = emptied: that coating's entries go). form: the particulars the card was drawn from;
// saved: the job as it is now (an operator may have saved since) - a section nobody touched keeps that.
function coatMergeRow(form, base, fins, sec, rows, saved, formEdited) {
  const cells = ['details', 'quantity', 'name', 'signature'];
  const keys = fins.map(fin => coatRowKey(base, fin));
  const touched = keys.some(k => rows[k] && (!rows[k].now ? cells.some(c => rows[k].was[c]) : cells.some(c => rows[k].now[c] !== rows[k].was[c])));
  const src = (form.particulars || {})[base];
  if (!touched) {
    const keep = formEdited ? src : saved;
    const list = coatEntriesOf(keep);
    return keep && list.length ? { ...keep, ...coatFlatOf(list, keep.details) } : keep;
  }
  const list = coatEntriesOf(src), of = coatEntryFinishes(form, sec, base);
  const d = new Date(), today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const split = v => String(v || '').split('|').map(x => x.trim());
  const kept = [], added = [];
  fins.forEach((fin, n) => {
    const r = rows[keys[n]];
    if (!r || !r.now) return;
    const { was, now } = r;
    let mine = list.map((e, i) => ({ e, i })).filter(x => of[x.i] === fin).map(x => ({ i: x.i, e: { ...x.e, finish: fin } }));
    if (mine.length) {
      // One value per entry goes to each; one value for several entries goes to all of them (as the server does).
      const put = (cell, part, conv) => {
        if (now[cell] === was[cell]) return;
        const vals = split(now[cell]);
        if (conv && !vals.every(v => conv(v))) return;   // a note, not dates
        const full = part === 'qty' ? mine.filter(x => String(x.e.qty || '') !== '') : mine;
        const to = vals.length === mine.length ? mine : vals.length === full.length ? full : null;
        if (to) to.forEach((x, k) => { x.e[part] = conv ? conv(vals[k]) : vals[k]; });
        else mine.forEach(x => { x.e[part] = conv ? conv(vals[0]) : now[cell]; });
      };
      put('quantity', 'qty'); put('name', 'machine'); put('signature', 'operator'); put('details', 'date', coatDmyToIso);
      kept.push(...mine);
      return;
    }
    const qty = split(now.quantity), each = v => { const x = split(v); return x.length === qty.length ? x : qty.map(() => String(v || '').trim()); };
    const dates = each(now.details), names = each(now.name), signs = each(now.signature);
    qty.forEach((q, k) => added.push({ qty: q, date: coatDmyToIso(dates[k]) || today, operator: signs[k] || null, machine: names[k] || null, finish: fin }));
  });
  const entries = [...kept.sort((a, b) => a.i - b.i).map(x => x.e), ...added];
  if (!entries.length) return undefined;
  const { finish, ...rest } = src || {};
  return { ...rest, ...coatFlatOf(entries, ''), entries };
}
// The effective particulars row list for THIS job - PARTICULARS_ROWS with the coating rows in their place: a Sheets and
// a Waste row for each coating (one coating in a section keeps the section's own key), named after it.
function particularsRowsFor(job) {
  const out = [];
  for (const r of PARTICULARS_ROWS) {
    if (r.key === 'uv_waste_sheets') continue;
    if (r.key !== 'coating_sheets_qty') { out.push(r); continue; }
    for (const sec of COAT_SECTIONS) {
      const fins = coatSectionFinishes(job, sec);
      if (!fins.length && sec.role === 'embellish') continue;
      (fins.length ? fins : [sec.generic]).forEach(fin => {
        const k = base => (fins.length > 1 ? coatRowKey(base, fin) : base);
        out.push({ key: k(sec.sheets), label: `${fin} Sheets Qty` }, { key: k(sec.waste), label: `${fin} Waste Sheets` });
      });
    }
  }
  return out;
}

let jobs = [];
let productRates = [];       // cached Product Rate table (finance feature), see loadProductRates()
let productAliases = [];     // cached Product Aliases, see loadProductAliases()
let companySettings = [];    // cached Company Settings (NTN, Destination), see loadCompanySettings()
let inventory = [];          // cached inventory items (refreshed on load + after mutations)
// Same list plus deleted paper items. A deleted item is only hidden: jobs,
// reports and history still look it up by id to name the paper.
let inventoryAll = [];
let stockGroups = [];        // cached stock groups entity (client/product/po_qty template shared across sub jobs)
// Helper: look up a group entity by id — returns undefined if not
// loaded yet (safe to fall back to the sub job's own fields in that
// case; loadStockGroups populates asynchronously on app boot).
function stockGroupById(id) {
  if (!id) return null;
  return (stockGroups || []).find(g => g && g.id === id) || null;
}
async function loadStockGroups() {
  try { stockGroups = await api('GET', '/api/stock-groups'); }
  catch (e) { console.error('loadStockGroups failed:', e.message); stockGroups = []; }
}
let mode = 'jobs';           // 'jobs' or 'inventory' — drives top-level view
let view = 'active';
// Jobs view layout: 'cards' (animated grid, default) or 'compact' (dense list).
// Persisted so each user keeps their preferred density across sessions.
let jobsViewMode = 'compact';   // the Track (animated) view is for clients only now (owner, 2026-10-27)
// Batch print — job IDs the user has ticked on the New Jobs tab. Only
// active while view === 'new'; auto-cleared when the tab changes.
const selectedNewJobIds = new Set();
let filterText = '';
let filterStage = '';
let filterClient = '';
// Machine filter: matches a job if any of its log entries' bylines reference
// the selected machine (parsed from "Name · Machine (Stage)"). Useful for
// answering "what's running on / has been run on machine X."
let filterMachine = '';
let filterPO = '';
let filterCode = '';   // Item Code box (the job card's Code), owner 2026-10-08
let filterPaper = '';  // Paper / cut-size box, owner 2026-12-18
let filterBatch = '';  // Batch No. box: the job card's Batch No. or any delivery's (owner, 2026-11-10)
// Shade-card filter — '' (all) | 'only' (shade cards only) | 'hide' (production only)
let filterShadeCard = '';
let filterLowIssue = false;   // Low Issuance button (owner, 2026-11-18)
let filterPmChecked = false;   // Ready tile's Checked toggle (owner, 2026-11-18): only PM-checked jobs
// The figures on the top cards are filters too (owner, 2026-11-25), like Checked: Pending Stock, In Progress, Ready
// (normal / MIL), Partial Delivered (normal / MIL). Click again to show everything.
let filterStatCard = '';
function statCardPass(j, k) {
  if (k === 'pending') return j.issuance_status === 'pending';
  if (k === 'active') return jobInView(j, 'active');
  if (k === 'ready') return inReadyTile(j) && !isMilJobRow(j) && !isPmChecked(j);
  if (k === 'ready-mil') return inReadyTile(j) && isMilJobRow(j) && !isPmChecked(j);
  if (k === 'partial') return isPartialDelivery(j) && !isMilJobRow(j) && !isPmChecked(j);
  if (k === 'partial-mil') return isPartialDelivery(j) && isMilJobRow(j) && !isPmChecked(j);
  return true;
}
function toggleStatCard(k) {
  filterStatCard = filterStatCard === k ? '' : k;
  if (filterStatCard) filterPmChecked = false;
  renderStats();
  if (filterStatCard && view !== 'all') setView('all'); else renderJobs();
}
let filterMil = false;   // MIL split button's left half (owner, 2026-11-17): only MIL jobs
let filterGroup = '';
let filterDateRange = '';
let filterDateFrom = '';
let filterDateTo = '';
let invFilterText  = '';
let invFilterType   = '';
let invFilterSize   = '';
let invFilterGsm    = '';
let invFilterStock  = '';
let invFilterOffcut = '';   // '' = all, 'fresh' = is_offcut=false, 'offcut' = is_offcut=true
// 'items' = normal paper-list view, 'pending' = list of jobs waiting for
// stock to be issued. Toggled via the green "Pending Stock" button at
// the top of the Inventory toolbar.
let invViewMode = 'items';
let selSection = null;

// ── Helpers ───────────────────────────────────────────────────
function isDone(j) { return j.stages && j.stages[STAGES.length-1]?.status === 'done'; }
// Yield % = delivered cartons ÷ planned PO qty × 100. Reads delivered from
// particulars first (single source of truth) and falls back to the legacy
// scalar j.delqty for older rows that may not have the particulars row set.
function jobYieldPct(j) {
  const planned   = parseFloat(j.qty) || 0;
  const fromParts = parseFloat(((j.particulars||{}).delivered_cartons_qty||{}).quantity) || 0;
  const delivered = fromParts || parseFloat(j.delqty) || 0;
  if (!planned || !delivered) return '—';
  return ((delivered / planned) * 100).toFixed(1) + '%';
}
// Returns { pct, formula } for two-line display on the tile's right-side
// stats column. Returns null when the numbers aren't ready yet so callers
// can omit the block entirely.
function jobYieldParts(j) {
  const planned   = parseFloat(j.qty) || 0;
  const fromParts = parseFloat(((j.particulars||{}).delivered_cartons_qty||{}).quantity) || 0;
  const delivered = fromParts || parseFloat(j.delqty) || 0;
  if (!planned || !delivered) return null;
  return {
    pct: ((delivered / planned) * 100).toFixed(1) + '%',
    formula: `${delivered.toLocaleString()} / ${planned.toLocaleString()}`,
  };
}
// Days in Production = days since the job card was created. For jobs still
// in flight this counts up every day; once the Delivered stage is reached it
// FREEZES at the delivered-on day so the card keeps showing the total
// turnaround forever. Same-day = 0, next day = 1, etc.
function jobDaysInProduction(j) {
  if (!j.created_at) return '—';
  const start = new Date(j.created_at).getTime();
  if (!isFinite(start)) return '—';
  let endTs = Date.now();
  const lastIdx = STAGES.length - 1;
  const t = j.stages && j.stages[lastIdx] && j.stages[lastIdx].time;
  if (t) {
    // stage.time is stored by fmtDMYT as "dd/mm/yyyy HH:MM" — that format
    // is NOT reliably parseable by `new Date()`, so we parse it manually.
    const m = String(t).match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
    if (m) {
      const ts = new Date(+m[3], +m[2]-1, +m[1], +(m[4]||0), +(m[5]||0)).getTime();
      if (isFinite(ts)) endTs = ts;
    } else {
      const ts = new Date(t).getTime();
      if (isFinite(ts)) endTs = ts;
    }
  }
  // Calendar-day diff (not rolling 24h). Same calendar date = 0, next
  // calendar day = 1 regardless of time-of-day. Uses local midnight
  // anchors so DST shifts don't skew the count.
  const s = new Date(start), e = new Date(endTs);
  const sMid = new Date(s.getFullYear(), s.getMonth(), s.getDate()).getTime();
  const eMid = new Date(e.getFullYear(), e.getMonth(), e.getDate()).getTime();
  const days = Math.max(0, Math.round((eMid - sMid) / 86400000));
  return String(days);
}
function isBlocked(j) { const si = j.stage_index||0; return j.stages && j.stages[si]?.status === 'blocked'; }
// True once the job's deadline day has been reached — drives the red
// "overdue" treatment on the Deadline fact and the Day counter. For a
// job still in progress that's "today vs deadline day". For a job
// already Delivered, "today" doesn't mean anything any more — instead
// it's checked against the Delivered stage's own timestamp, so a job
// that shipped AFTER its deadline stays flagged red permanently (a
// record that it missed the date), while one delivered on time or
// early stays black. Compared at local midnight so the whole deadline
// day counts as "reached", not just the instant it passes.
function isDeadlinePassed(j) {
  if (!j || !j.deadline) return false;
  const m = String(j.deadline).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return false;
  const dl = new Date(+m[1], +m[2]-1, +m[3]).getTime();
  if (!isFinite(dl)) return false;
  let refTs = Date.now();
  let refIsDeliveredStamp = false;
  if (isDone(j)) {
    const lastIdx = STAGES.length - 1;
    const t = j.stages && j.stages[lastIdx] && j.stages[lastIdx].time;
    if (t) {
      // Same "dd/mm/yyyy HH:MM" parsing as jobDaysInProduction — stage.time
      // isn't reliably parseable by plain `new Date()`.
      const tm = String(t).match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
      if (tm) {
        const ts = new Date(+tm[3], +tm[2]-1, +tm[1], +(tm[4]||0), +(tm[5]||0)).getTime();
        if (isFinite(ts)) { refTs = ts; refIsDeliveredStamp = true; }
      } else {
        const ts = new Date(t).getTime();
        if (isFinite(ts)) { refTs = ts; refIsDeliveredStamp = true; }
      }
    }
  }
  const ref = new Date(refTs);
  const refMid = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()).getTime();
  // Delivered ON the deadline day is on time, not late — only days AFTER
  // the deadline count as late for a shipped job. The in-progress case
  // (refTs = now) still uses >= so the deadline day itself shows as
  // "reached" while the job is still open.
  return refIsDeliveredStamp ? (refMid > dl) : (refMid >= dl);
}
// Ready to Deliver = at stage 6, not done, AND nothing has shipped yet.
// The moment a partial delivery is recorded the job moves out of this
// tab into "Partially Delivered" so the queue only shows work that hasn't
// been touched at all.
function isStorage(j) { return !isDone(j) && !isPartialDelivery(j) && (j.stage_index||0) === STAGES.indexOf('Ready to Deliver'); }
// Partial delivery: at least one shipment recorded but the running total
// is still short of the booked P.O. qty. Sits between "Ready to Deliver"
// (nothing shipped yet) and "Delivered" (all shipped). Own tab so admin
// can see everything that needs another shipment at a glance. Cartons is
// the only unit tracked — booked qty (j.qty) and delivered totals live
// in the same unit so no derivation is needed anywhere.
// When a recorded delivery happened, in ms. The DATE is what people see
// and can now edit after the fact, so it wins; the entry's own `at` stamp
// only lends its time of day while the two still agree (an unedited entry).
// Before this, report date filters read `at` first - an edited date moved
// the Delivery Date column but not the filters.
function deliveryEntryMs(d) {
  if (!d) return NaN;
  const atMs   = d.at ? new Date(d.at).getTime() : NaN;
  const dateMs = d.date ? new Date(String(d.date).slice(0, 10) + 'T12:00:00').getTime() : NaN;
  if (isFinite(dateMs)) {
    return (isFinite(atMs) && localDateISO(new Date(atMs)) === String(d.date).slice(0, 10)) ? atMs : dateMs;
  }
  return atMs;
}
function totalDeliveredCartons(j) {
  const list = Array.isArray(j && j.deliveries) ? j.deliveries : [];
  return list.reduce((a, d) => {
    const n = parseFloat(String((d && d.cartons) || '').replace(/[^0-9.\-]/g, ''));
    return a + (Number.isFinite(n) ? n : 0);
  }, 0);
}
// MIL-group member tiles: a sub job's own PO Qty / PO No. fields aren't
// meaningful (production is pooled and FIFO-allocated to real client
// POs only at delivery time via /api/groups/deliver), so the tile shows
// what actually shipped instead — each delivery's cartons + po_no,
// pipe-joined in shipment order. Returns null when nothing has shipped
// yet (caller falls back to the normal PO Qty / PO No. display).
function milTileShipmentFacts(j) {
  const deliveries = Array.isArray(j && j.deliveries) ? j.deliveries : [];
  if (!deliveries.length) return null;
  return {
    qtyLine: deliveries.map(d => esc(String((d && d.cartons) || '').trim() || '—')).join(' | '),
    poLine:  deliveries.map(d => esc(String((d && d.po_no) || '').trim() || '—')).join(' | '),
  };
}
// True when more has been delivered than the job's own Unit Carton Qty —
// an impossible/anomalous state (data entry mistake somewhere upstream:
// wrong Ups, wrong Sheets Qty, or a delivery logged against the wrong
// job). Zero shortfall (delivered exactly matches) is a normal, cleanly-
// finished job and does NOT flag. Feeds the small red mark on the job
// tile so whoever's watching the Delivered tab notices and fixes it —
// also the exact case the wastage formula can't sanity-check on its own.
function isOverDelivered(j) {
  const cartonQty = parseFloat(j && j.cartonqty) || 0;
  if (cartonQty <= 0) return false;
  return totalDeliveredCartons(j) > cartonQty;
}
function overDeliveredMarkHtml(j) {
  if (!isDone(j) || !isOverDelivered(j)) return '';
  const cartonQty = parseFloat(j.cartonqty) || 0;
  const delivered = totalDeliveredCartons(j);
  const over = delivered - cartonQty;
  return `<span title="Delivered (${delivered.toLocaleString()}) exceeds Unit Carton Qty (${cartonQty.toLocaleString()}) by ${over.toLocaleString()} — check these values." style="display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:#dc2626;color:#fff;font-size:10px;font-weight:800;line-height:1;flex:0 0 auto;">!</span>`;
}
// What a job has to ship to be delivered: its PO Qty; a MIL job: every Ready carton (else unit carton), or the PO if
// more - most MIL jobs have no PO. Same as isCartonsLeft() below and the server's deliveryTargetQty (owner,
// 2026-11-20: the job card's delivery box used the PO only - E-149 read FULLY DELIVERED in the Partial tab).
// A Shade Card that is also a New product / Repeat / Artwork changed job has two kinds of delivery (owner, 2026-12-22):
// the shade card's (j.shade_deliveries) and the job's own (j.deliveries), as any normal job. Any other shade card, and one
// closed before this came in, is only a shade card, as before. Same as the server's.
const TWO_DELIVERIES_SINCE = Date.parse('2026-12-23T00:00:00+05:00');   // jobs closed before this stay as they were
function isDcDelivery(d) { return /^DC-\d+$/i.test(String((d && d.notes) || '').trim()); }
function hasTwoDeliveries(j) {
  if (!j || !j.is_shade_card || !['new_product', 'repeat', 'design_change'].includes(j.job_type)) return false;
  return (j.stage_index || 0) < 7 || shadeDeliveriesOf(j).length > 0 || (Array.isArray(j.deliveries) && j.deliveries.some(d => d && !isDcDelivery(d) && Date.parse(d.at) >= TWO_DELIVERIES_SINCE));
}
// The station's own name: Ready to Deliver is worked at the Dispatch station (owner, 2026-12-22); the job's stage keeps its name.
// Ready to Deliver has its own station again (owner, 2026-12-23): 'Dispatch' only at the Dispatch.
function stationNameOf(i) { return i === STAGES.length - 2 && typeof stationIsDispatch === 'function' && stationIsDispatch() ? 'Dispatch' : (STAGES[i] || ''); }
function isShadeOnly(j) { return !!(j && j.is_shade_card) && !hasTwoDeliveries(j); }
// A shade card with no PO Qty and no carton delivery is a proof so far: not in the job reports, the PO Register or the
// job checks (missing qty, warnings).
function isProofJob(j) {
  return isShadeOnly(j) || (!!(j && j.is_shade_card) && !(parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) > 0) && !(j.deliveries || []).some(d => d && !isDcDelivery(d)));
}
// A delivery that was a shade card's copies, not cartons sold.
function isShadeShipment(j, d) { return !!(j && j.is_shade_card) && (isShadeOnly(j) || isDcDelivery(d)); }
function shadeDeliveriesOf(j) { return Array.isArray(j && j.shade_deliveries) ? j.shade_deliveries : []; }
// Both deliveries are asked for (owner, 2026-12-22): the cartons went out but the shade card did not - the job stays in
// Partially Delivered until it does (or the PM finalizes it); the shade card went out first - its UC delivery is pending.
// Only for deliveries recorded since this came in, not the old ones.
function shadeCardSent(j) { return shadeDeliveriesOf(j).length > 0 || (Array.isArray(j.deliveries) && j.deliveries.some(isDcDelivery)); }
function isShadePending(j) {
  if (!hasTwoDeliveries(j) || shadeCardSent(j) || (j.stages && j.stages[7] && j.stages[7].finalized)) return false;
  return (Array.isArray(j.deliveries) ? j.deliveries : []).some(d => d && Date.parse(d.at) >= TWO_DELIVERIES_SINCE);
}
function isUcPending(j) {
  return hasTwoDeliveries(j) && !isDone(j) && shadeCardSent(j) && !(j.deliveries || []).some(d => d && !isDcDelivery(d));
}
// The PM can close a shade card whose cartons will not be made (no PO Qty), or one already at Ready.
function canCloseUcPending(j) { return isUcPending(j) && (isProofJob(j) || (j.stage_index || 0) >= 6); }
function deliveryPendingBadgeHtml(j) {
  const b = (bg, t, tip) => ` <span class="badge" style="background:${bg};color:#fff;font-weight:800;letter-spacing:0.02em;white-space:nowrap;font-size:10px;padding:2px 8px;" title="${tip}">${t}</span>`;
  if (isShadePending(j)) return b('#be185d', '&#9888; SHADE CARD DELIVERY PENDING', 'The cartons were delivered, the shade card was not - record its Shade Card Delivery');
  if (isUcPending(j)) return b('#c2410c', '&#9888; UC DELIVERY PENDING', 'The shade card was delivered - the unit cartons are still to be delivered');
  return '';
}
// Said when a delivery is recorded.
function deliveryPendingNote(j) { return isShadePending(j) ? ' - shade card delivery pending' : isUcPending(j) ? ' - UC delivery pending' : ''; }
const SHADE_BTN = 'background:var(--bf-delivery);border-color:var(--bf-delivery-border);color:var(--bf-delivery-text);font-weight:700;';   // button family: Delivery
function deliveryTargetCartons(j) {
  const n = v => parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0;
  let booked = n(j && j.qty);
  if (j && (j.stock_group_name || j.group_job_id) && !isShadeOnly(j)) booked = Math.max(booked, readyCartonsTotal(j) || n(j.cartonqty));
  return booked;
}
function isPartialDelivery(j) { return isPartialCartons(j) || isShadePending(j); }
// A MIL job is stock: it is delivered on whatever POs come. Partial (owner, 2026-12-27: "apply across whole app") = a PO it
// was delivered on is still short of its PO Qty in the PO Register, all job cards' deliveries on that PO together - not
// that its own stock is not all shipped (isCartonsLeft). The POs come from the server, mil-pos.js.
let milOpenPos = new Map();
const milPoKey = (g, no) => [g, no].map(v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase()).join('|');
async function loadMilOpenPos() {   // true: something changed
  try {
    const list = await api('GET', '/api/mil-open-pos');
    if (!Array.isArray(list)) return false;
    const now = new Map(list.map(x => [milPoKey(x.g, x.po), x]));
    const changed = JSON.stringify([...now]) !== JSON.stringify([...milOpenPos]);
    milOpenPos = now;
    return changed;
  } catch (e) { console.warn('MIL POs:', e && e.message); return false; }
}
function milGroupNameOf(j) { return j.stock_group_name || (stockGroupById(j.group_job_id) || {}).product || ''; }
// The PO of that number for this MIL job's product, while it is not fully delivered.
function milOpenPo(j, no) { return (isMilJobRow(j) && String(no || '').trim() && milOpenPos.get(milPoKey(milGroupNameOf(j), no))) || null; }
// The same, partly delivered: something went, and it is short by more than the company's tolerance.
function milShortPo(j, no) { const x = milOpenPo(j, no); return x && x.got > 0 && x.got < poEnough({ company: x.company, qty: x.want }) ? x : null; }
function milShortPosOf(j) {
  const nos = (Array.isArray(j.deliveries) ? j.deliveries : []).filter(d => d && !isShadeShipment(j, d)).map(d => d.po_no || j.ref);
  return [...new Set(nos.map(no => milShortPo(j, no)).filter(Boolean))];
}
// Cartons a partly delivered job still owes: a MIL job, those of its POs.
function partialLeftCartons(j) {
  if (isMilJobRow(j) && !isShadeOnly(j)) return milShortPosOf(j).reduce((a, x) => a + x.want - x.got, 0);
  return Math.max(0, (deliveryTargetCartons(j) || 0) - totalDeliveredCartons(j));
}
// A MIL job with deliveries whose POs are complete: not partial, its other stock waits for the next PO.
function isMilStockLeft(j) { return isMilJobRow(j) && !isShadeOnly(j) && !isDone(j) && totalDeliveredCartons(j) > 0 && !isPartialDelivery(j); }
// Its cartons alone, for the sale figures and Billing.
function isPartialCartons(j) {
  if (isMilJobRow(j) && !isShadeOnly(j)) return !isDone(j) && milShortPosOf(j).length > 0;
  return isCartonsLeft(j);
}
// Some of the job's own cartons went out and some are still to ship (a normal job: that is partial).
function isCartonsLeft(j) {
  let booked = parseFloat(String((j && j.qty) || '').replace(/[^0-9.\-]/g, '')) || 0;
  // MIL jobs (owner, 2026-11-17): done only once every Ready carton (else unit carton) has shipped, or the
  // PO if more - most have no PO. Same as the server's deliveryTargetQty.
  if (j && (j.stock_group_name || j.group_job_id) && !isShadeOnly(j)) {
    if (j.stages && j.stages[7] && j.stages[7].finalized) return false;
    booked = Math.max(booked, readyCartonsTotal(j) || (parseFloat(String(j.cartonqty || '').replace(/[^0-9.\-]/g, '')) || 0));
    const got = totalDeliveredCartons(j);
    return got > 0 && got < booked;
  }
  if (!booked) return false;
  const fromLedger = totalDeliveredCartons(j);
  // A job already at the Delivered stage is normally closed — a legacy
  // delqty rounding mismatch (yield shortfall, historical typos) must
  // not retro-flip it into Partial. But a REAL ledger shortfall (actual
  // shipments recorded, genuinely still short of booked) is not a
  // rounding artifact — it's real cartons still sitting ready, so it
  // still counts even once the job has reached Delivered. Exception:
  // finalizeAsDelivered() stamps stages[7].finalized when the PM
  // deliberately closes a job and waives the remainder — that's a
  // knowing decision, not an oversight, so it stays fully delivered
  // even with a ledger shortfall.
  if ((j && j.stage_index) === 7) {
    if (j.stages && j.stages[7] && j.stages[7].finalized) return false;
    // Short of the PO but within the company's tolerance: delivered (owner, 2026-11-05).
    const band = typeof jobTolBand === 'function' ? jobTolBand(j) : null;
    if (band && fromLedger >= band.lo) return false;
    return fromLedger > 0 && fromLedger < booked;
  }
  // Sent back from Delivered because Ready cartons were still unshipped
  // (undoFinalizeDelivery): partial until those ship, even past booked.
  if (isReopenedDelivery(j) && fromLedger > 0) return true;
  // Prefer the deliveries[] running total (accurate per-shipment record);
  // fall back to legacy delqty so jobs whose delivered qty was typed
  // straight on the job card (before the ledger existed) still register
  // as partial once shipping starts.
  const fromLegacy = parseFloat(String((j && j.delqty) || '').replace(/[^0-9.\-]/g, '')) || 0;
  const delivered = fromLedger || fromLegacy;
  return delivered > 0 && delivered < booked;
}
// Partial ready: the Pasting operator recorded some pasted qty but
// hasn't advanced the job to Ready to Deliver yet. That means those
// cartons are physically ready to ship even though the job is still
// officially at Pasting. Sums entries[] (multi-pass) or the joined
// quantity string ("10000 | 5000"), whichever the row uses.
function pastedCartonsTotal(j) {
  if (!j) return 0;
  // Server-side pre-computed field (client-view projection). Trust it
  // when present so the tile still works even if the particulars slice
  // wasn't included in the projection for any reason.
  if (typeof j.pasted_ready_cartons === 'number' && j.pasted_ready_cartons > 0) {
    return j.pasted_ready_cartons;
  }
  // Parse own particulars if present.
  const readFrom = (p) => {
    if (!p) return 0;
    if (Array.isArray(p.entries) && p.entries.length) {
      return p.entries.reduce((a, e) => {
        const n = parseFloat(String((e && e.qty) || '').replace(/[^0-9.\-]/g, ''));
        return a + (Number.isFinite(n) ? n : 0);
      }, 0);
    }
    return String(p.quantity || '').split('|').reduce((a, s) => {
      const n = parseFloat(String(s).replace(/[^0-9.\-]/g, ''));
      return a + (Number.isFinite(n) ? n : 0);
    }, 0);
  };
  const fromOwn = readFrom(j.particulars && j.particulars.pasted_cartons_qty);
  if (fromOwn > 0) return fromOwn;
  // Client-view fallback: if we're rendering a slim projection (from
  // /api/admin/client-view without the particulars slice), look up the
  // full job in the admin's own `jobs` cache — that's already loaded
  // on the page for anyone with admin rights. Real clients don't have
  // this cache, but they get the pre-computed field above from the
  // server so the tile still works.
  if (typeof jobs !== 'undefined' && Array.isArray(jobs)) {
    const full = jobs.find(x => x && x.id === j.id);
    if (full && full !== j) return readFrom(full.particulars && full.particulars.pasted_cartons_qty);
  }
  return 0;
}
// Ready qty for a job that hasn't formally reached the Ready/Delivered
// stage yet. QC can sign off "Ready to Delivery Qty" (readyCartonsTotal)
// on a batch before the job's stage_index has caught up to Pasting —
// e.g. a rush portion QC'd and set aside while the rest of the job is
// still mid-production. That confirmed QC figure is the authoritative
// one whenever it exists; Pasting's own running total is only a proxy
// for "ready" before QC has signed off on anything.
function earlyReadyTotal(j) {
  return readyCartonsTotal(j) || pastedCartonsTotal(j);
}
// The "good output" figure wastage is measured against: QC's Ready qty, else Pasting's, and if neither
// was ever entered (the job went out without that step), the quantity actually delivered.
function wastageGoodQty(j) {
  return earlyReadyTotal(j) || totalDeliveredCartons(j) || 0;
}
// PM Check (owner, 2026-11-18) - see pmCheckValue on the server. Box on Ready / Partial Ready jobs; checked
// while no delivery came after the check (a partial or full delivery clears it).
function pmCheckEligible(j) {
  return !!j && !j.deleted_at && !isDone(j) && !isPartialDelivery(j) && (isStorage(j) || isPartialReady(j));
}
// Billing (owner, 2026-12-22): the PM check is the Bill mark now. A billed job - ticked, or its delivery details saved -
// is in Billing until its delivery is recorded; a partly delivered job can be billed again for its next delivery.
// (pmCheckEligible above stays for the Dispatch Incharge's check, which ends with the first delivery.)
function billEligible(j) {
  return !!j && !j.deleted_at && (pmCheckEligible(j) || isPartialCartons(j) || isCartonsLeft(j));
}
function isPmChecked(j) {
  if (!billEligible(j)) return false;
  const c = j.pm_check;
  if (!c || !c.at) return false;
  const n = Array.isArray(j.deliveries) ? j.deliveries.length : 0;
  return n <= (+c.n || 0) && totalDeliveredCartons(j) <= (+c.del || 0);
}
function canPmCheck() { return isSuperAdmin() || hasPerm('job_btn_pm_check'); }
// DI check (owner, 2026-11-25): the Dispatch Incharge (the Ready to Deliver station) checked the Ready qty with his
// PIN and saved it - a green sign beside PM ✓, so the PM knows. Not a box: only the station sets it.
function diCheckHtml(j) {
  if (typeof isOfficeChecked !== 'function' || !isOfficeChecked(j)) return '';
  const c = j.office_check || {};
  return `<span class="di-check" title="Checked by the Dispatch Incharge${c.by ? ' - ' + esc(c.by) : ''}${c.at ? ' · ' + esc(fmtDMYT12(c.at)) : ''}" onclick="event.stopPropagation()">DI &#10003;</span>`;
}
function pmCheckBoxHtml(j) {
  if (!billEligible(j) || !seeBtn('job_btn_pm_check')) return '';
  const on = isPmChecked(j), can = canPmCheck(), c = j.pm_check || {};
  const tip = on
    ? `Billed by the PM${c.by ? ' - ' + c.by : ''}${c.at ? ' · ' + fmtDMYT12(c.at) : ''}${c.via === 'station' ? ' (Ready qty saved at the station)' : ''}${can ? ' - click to take it out of Billing' : ''}`
    : (can ? 'PM: tick to send this job to Billing' : 'Not billed by the PM yet');
  return `<label class="pm-check${on ? ' is-on' : ''}" data-acc="job_btn_pm_check" title="${esc(tip)}" onclick="event.stopPropagation()"><input type="checkbox" ${on ? 'checked' : ''} ${can ? '' : 'disabled'} onchange="togglePmCheck(${j.id}, this.checked)">Bill</label>`;
}
async function togglePmCheck(id, on) {
  try {
    const upd = await api('POST', `/api/jobs/${id}/pm-check`, { checked: !!on });
    const i = (jobs || []).findIndex(x => x && x.id === id);
    if (i >= 0 && upd) jobs[i] = { ...jobs[i], ...upd };
    notify(on ? `E-${id} is in Billing` : `E-${id} taken out of Billing`);
  } catch (e) { notify('Error: ' + e.message); }
  renderStats(); renderJobs();
}
function togglePmCheckedFilter() {
  filterPmChecked = !filterPmChecked;
  if (filterPmChecked) filterStatCard = '';   // one card filter at a time
  renderStats();
  if (filterPmChecked && view !== 'all') setView('all'); else renderJobs();
}
function isPartialReady(j) {
  if (!j) return false;
  const stage = j.stage_index || 0;
  if (stage >= 6) return false; // Already at Ready or later
  return earlyReadyTotal(j) > 0;
}
// Delivery eligibility — normally a job must reach Ready to Deliver (or
// have some ready cartons recorded early). Shade cards skip that gate
// entirely: they're proofs, not full production runs, so ticking Shade
// Card on a job — even mid-stage — makes it deliverable right away.
// "Ticking the box makes the job work as a shade card" per owner ask.
function canDeliverNow(j) {
  if (!j) return false;
  if (isShadeOnly(j)) return true;
  return (j.stage_index || 0) >= 6 || isPartialReady(j);
}
function readyCartonsTotal(j) {
  if (!j) return 0;
  const readFrom = (p) => {
    if (!p) return 0;
    if (Array.isArray(p.entries) && p.entries.length) {
      return p.entries.reduce((a, e) => {
        const n = parseFloat(String((e && e.qty) || '').replace(/[^0-9.\-]/g, ''));
        return a + (Number.isFinite(n) ? n : 0);
      }, 0);
    }
    return String(p.quantity || '').split('|').reduce((a, s) => {
      const n = parseFloat(String(s).replace(/[^0-9.\-]/g, ''));
      return a + (Number.isFinite(n) ? n : 0);
    }, 0);
  };
  const fromOwn = readFrom(j.particulars && j.particulars.delivered_cartons_qty);
  if (fromOwn > 0) return fromOwn;
  if (typeof jobs !== 'undefined' && Array.isArray(jobs)) {
    const full = jobs.find(x => x && x.id === j.id);
    if (full && full !== j) return readFrom(full.particulars && full.particulars.delivered_cartons_qty);
  }
  return 0;
}
// "Carton Shipper" (formerly "Cartons/Packets" - the stored keys keep the
// old names) as this app shows it: the finance-side override
// (jobs.cartons_packets, set on the Record Delivery form) when one exists,
// otherwise whatever the tracker's Pasting station recorded. The station's
// own JSONB row is never overwritten — see the column's comment in
// server.js for why.
// One delivery's Carton Shipper (owner, 2026-10-08: it used to be one job
// figure that every new delivery overwrote). Entries carry their own
// cartons_packets once the job has any; a job none of whose entries do yet
// (recorded before this) still shows the old job figure on each, as before.
// Returns { value, legacy }.
function jobHasPerDeliveryShipper(j) {
  const list = Array.isArray(j && j.deliveries) ? j.deliveries : [];
  return list.some(d => d && typeof d === 'object' && Object.prototype.hasOwnProperty.call(d, 'cartons_packets'));
}
function deliveryShipper(j, i) {
  // A job recorded before per-delivery figures: read it exactly as the
  // server stores it on its first delivery edit (freezeLegacyShippers) - a
  // job-level figure belongs to EVERY delivery (that is what each card
  // showed); with none, the Station's count goes onto the latest delivery
  // only. Before (owner, 2026-10-15) the cards showed the figure on every
  // delivery but the MIL / Jobs reports counted it once (2 x 15 -> 15).
  if (!jobHasPerDeliveryShipper(j)) {
    const own = jobOwnShipper(j);
    if (own !== null) return { value: own, legacy: true };
    const n = Array.isArray(j && j.deliveries) ? j.deliveries.length : 0;
    return { value: i === n - 1 ? readyPacketsQtyTotal(j) : null, legacy: true };
  }
  const d = (j.deliveries || [])[i];
  const raw = d && d.cartons_packets;
  const n = (raw === null || raw === undefined || raw === '') ? null : Number(raw);
  return { value: Number.isFinite(n) ? n : null, legacy: false };
}
// The job's Carton Shipper in total: every delivery's own figure added up,
// or the old job figure for a job recorded before per-delivery figures.
function jobShipperTotal(j) {
  return (j.deliveries || []).reduce((a, d, i) => a + (deliveryShipper(j, i).value || 0), 0);
}
// The job-level Carton Shipper typed before per-delivery figures (null if none).
function jobOwnShipper(j) {
  if (!j || j.cartons_packets === null || j.cartons_packets === undefined || j.cartons_packets === '') return null;
  const n = Number(j.cartons_packets);
  return Number.isFinite(n) ? n : null;
}
function cartonsPacketsFor(j) {
  if (!j) return 0;
  if (j.cartons_packets !== null && j.cartons_packets !== undefined && j.cartons_packets !== '') {
    const n = Number(j.cartons_packets);
    if (Number.isFinite(n)) return n;
  }
  return readyPacketsQtyTotal(j);
}
// "Cartons/Packets" — the ready_packets_qty field the Pasting operator (and
// Ready to Deliver/QC) write in their own station entry, under "Packets /
// Cartons". Distinct from Unit Cartons: this is a physical carton/packet
// count, not the unit-carton production quantity. Same entries[]-or-
// pipe-joined-quantity shape as readyCartonsTotal above, read-only here —
// this app never writes to it, only displays what the tracker's stations
// already recorded.
// Total cartons packed = Carton Shipper + Loose Carton Shipper (owner,
// 2026-10-13: 1400x3 and loose 200x2 = 5 cartons).
function readyPacketsQtyTotal(j) {
  if (!j) return 0;
  const p = j.particulars || {};
  return shipperCartonsOf(p.ready_packets_qty) + shipperCartonsOf(p.loose_shipper_qty);
}
// Shipper lines of a row up to a date, for reports: entries dated later are
// left out; a row with no dated entries counts whole.
function shipperLinesUpTo(row, asOf) {
  if (!row) return [];
  const parts = Array.isArray(row.entries) && row.entries.length
    ? row.entries.filter(e => { const d = jrMilEntryIso(e && e.date); return !(d && asOf && d > asOf); }).map(e => (e && e.qty) || '')
    : String(row.quantity || '').split('|');
  return parts.flatMap(shipperLines);
}
// Lines added up per qty in each carton: "1400x8 + 1500x5" (a plain count,
// with no qty per carton, is shown as just the number).
function shipperLinesText(lines) {
  const by = new Map(); let plain = 0;
  for (const l of lines || []) { if (!(l.cartons > 0)) continue; if (l.per > 0) by.set(l.per, (by.get(l.per) || 0) + l.cartons); else plain += l.cartons; }
  const fmt = n => String(+(+n).toFixed(3));
  const out = [...by.entries()].sort((a, b) => b[0] - a[0]).map(([per, n]) => `${fmt(per)}x${fmt(n)}`);
  if (plain) out.push(fmt(plain));
  return out.join(' + ');
}
// Record Delivery's Carton Shipper starts at what is left: packed (Carton
// Shipper + Loose) minus what earlier shipments took (owner, 2026-10-13:
// 50 packed, 30 shipped -> 20). Blank when nothing is left, or when earlier
// shipments of an older job carry no figure of their own.
function shipperPrefill(j) {
  const packed = cartonsPacketsFor(j);
  if (!(packed > 0)) return '';
  const list = Array.isArray(j.deliveries) ? j.deliveries : [];
  if (!list.length) return packed;
  if (!jobHasPerDeliveryShipper(j)) return '';
  const shipped = list.reduce((a, d, i) => a + (deliveryShipper(j, i).value || 0), 0);
  const left = packed - shipped;
  return left > 0 ? +left.toFixed(3) : '';
}
// What is left of each kind of shipper carton (owner, 2026-11-30): packed at the Station (Carton Shipper, or Loose)
// less the lines earlier deliveries took - "1200x24" packed, "1200x4" delivered -> "1200x20". null when an earlier
// delivery has only a count (which cartons it took isn't known) - then the old count prefill.
function shipperLeftText(j, kind) {
  const p = (j && j.particulars) || {};
  const list = Array.isArray(j && j.deliveries) ? j.deliveries : [];
  if (list.some(d => d && !d.shipper_lines && !d.loose_lines && Number(d.cartons_packets) > 0)) return null;
  const by = new Map();
  for (const l of shipperLinesUpTo(kind === 'loose' ? p.loose_shipper_qty : p.ready_packets_qty, null)) by.set(l.per, (by.get(l.per) || 0) + l.cartons);
  for (const d of list) for (const l of shipperLines(d && (kind === 'loose' ? d.loose_lines : d.shipper_lines))) by.set(l.per, (by.get(l.per) || 0) - l.cartons);
  return shipperLinesText([...by.entries()].map(([per, cartons]) => ({ per, cartons })));
}
function shipperFormPrefill(j, kind) {
  const t = shipperLeftText(j, kind);
  return t === null ? (kind === 'loose' ? '' : shipperPrefill(j)) : t;
}
// "1200x4", "1200x4 + 1000x2" or a plain count.
function shipperTextOk(t) {
  return String(t || '').split('+').map(x => x.trim()).filter(Boolean)
    .every(x => /^\d+(\.\d+)?\s*[x×*]\s*\d+(\.\d+)?$/i.test(x) || /^\d+(\.\d+)?$/.test(x));
}
function shipperTextCount(t) { return shipperLines(t).reduce((a, l) => a + l.cartons, 0); }
// A recorded delivery's Carton Shipper as written: its lines, or (older) its count.
function deliveryShipperShown(j, i) {
  const d = (j.deliveries || [])[i] || {};
  if (d.shipper_lines) return d.shipper_lines;
  if (d.loose_lines) return '';
  const v = deliveryShipper(j, i).value;
  return v > 0 ? String(v) : '';
}
// Carton Shipper / Loose Carton Shipper are written "1600x20" - 20 cartons
// with 1600 in each (owner, 2026-10-13). Older entries are a plain carton
// count ("6"). per = qty in each carton (0 when not given), cartons = count.
function shipperParse(raw) {
  const s = String(raw ?? '').trim();
  const m = /^([\d.]+)\s*[x×*]\s*([\d.]+)$/i.exec(s);
  if (m) return { per: parseFloat(m[1]) || 0, cartons: parseFloat(m[2]) || 0 };
  const n = parseFloat(s.replace(/[^0-9.\-]/g, ''));
  return { per: 0, cartons: Number.isFinite(n) ? n : 0 };
}
// One entry can hold several lines joined by "+" ("1600x20+1400x3" - two
// kinds of shipper carton the same day).
function shipperLines(raw) {
  return String(raw ?? '').split('+').map(s => s.trim()).filter(Boolean).map(shipperParse);
}
// Cartons in a shipper row: its entries (or pipe-joined quantity), every
// line of each, added up.
function shipperCartonsOf(row) {
  if (!row) return 0;
  const parts = Array.isArray(row.entries) && row.entries.length
    ? row.entries.map(e => (e && e.qty) || '')
    : String(row.quantity || '').split('|');
  return parts.reduce((a, s) => a + shipperLines(s).reduce((b, l) => b + l.cartons, 0), 0);
}
// ── Linked Jobs (pairwise) ────────────────────────────────────────
// Resolve a job by id from whichever cache is loaded — the admin `jobs`
// array (admin dashboard + admin's "Client View" preview) or the real
// client portal's `clientJobs` array. Used to look up a linked partner's
// details (PO number, name) from either context without duplicating data
// on the wire.
function resolveJobForClient(id) {
  if (typeof jobs !== 'undefined' && Array.isArray(jobs)) {
    const hit = jobs.find(x => x && x.id === id);
    if (hit) return hit;
  }
  if (typeof clientJobs !== 'undefined' && Array.isArray(clientJobs)) {
    return clientJobs.find(x => x && x.id === id) || null;
  }
  return null;
}
// Persistent "🔗 Linked with E-x" badge — shown on both linked jobs, in
// the admin compact list, card view, AND client view, so the connection
// is visible from the moment they're linked, not just at delivery time.
// Clickable to jump to the partner's card in admin views; static in the
// real client portal (clients don't have an edit modal to jump into).
function linkedJobBadgeHtml(j, clientPreview) {
  if (!j || !j.linked_job_id) return '';
  const lid = j.linked_job_id;
  // Always clickable now. Both admin (Jobs tab) and client (Client View)
  // open the linked partner in a floating "compare" side-panel so both
  // linked tiles are visible at once (they were printed together to
  // share cost — usually looked at together). From the side panel the
  // admin can still click Edit/View on the linked tile to open its full
  // modal. openLinkedJobCompare falls back to a scroll+toast if the
  // partner isn't rendered in the current filtered view.
  const click = ` onclick="event.stopPropagation();openLinkedJobCompare(${lid})"`;
  const title = clientPreview
    ? `Linked with Job E-${lid} — click to open side-by-side compare (click again to close)`
    : `Linked with Job E-${lid} — click to open side-by-side compare (click again to close). Click Edit/View inside the side panel to open its full modal.`;
  return `<span class="badge" title="${title}"${click} style="background:#ede9fe;color:#5b21b6;font-weight:700;letter-spacing:0.02em;cursor:pointer;">E-${lid}</span>`;
}
// Break down a partial-delivery job into three visible buckets:
//   delivered  — cartons already shipped (amber)
//   ready      — cartons physically finished but not yet shipped (green)
//   inProcess  — booked − delivered − ready (sky blue)
// Any zero bucket is omitted. Returns segmented HTML for the top badge.
// A partly delivered job says so in words (owner, 2026-11-25) - on the Jobs tab tiles and at the Station.
// As the Deliveries box says it (owner, 2026-11-26): "PARTIAL — 53,600 UNIT CARTONS LEFT", small so it fits the tile.
function partialDeliveredSignHtml(j) {
  const left = j ? partialLeftCartons(j) : 0;
  // "PARTIAL — 53,600uc left in PO" (owner, 2026-11-26).
  const unit = isShadeOnly(j) ? ' copies' : 'uc';
  return `<span class="badge" style="background:#f59e0b;color:#fff;font-weight:800;letter-spacing:0.02em;white-space:nowrap;font-size:10px;padding:2px 8px;" title="Partly delivered - ${left.toLocaleString()}${unit} still to ship on the PO">PARTIAL${left ? ` &mdash; ${left.toLocaleString()}${unit} left in PO` : ''}</span>`;
}
// A stage pill's colour exactly as the Jobs tab paints it (owner, 2026-11-25: the Station's pills the same) - done /
// active / blocked, the half-orange Delivered of a partial delivery, the half-green Ready of a partial ready.
function jobStagePillCls(j, i) {
  const si = j.stage_index || 0, done = isDone(j), blocked = isBlocked(j), pending_ = j.issuance_status === 'pending';
  const lastLog = jobLastLog(j);
  const regressed = !!(lastLog && /back to /i.test(String(lastLog.notes || '')));
  const partialDelv = isPartialDelivery(j), partialReady = isPartialReady(j) && !partialDelv;
  const readyIdx = STAGES.indexOf('Ready to Deliver');
  let cls = 's-pending';
  if (j.stages && j.stages[i] && j.stages[i].status === 'done') cls = 's-done';
  else if (i === si && !done && !(pending_ && i === 1)) cls = (blocked || regressed) ? 's-blocked' : 's-active';
  if (i === STAGES.length - 1 && partialDelv) cls = 's-partial';
  if (i === readyIdx && partialReady && cls === 's-pending') cls = 's-partial-ready';
  if (i === readyIdx && si === readyIdx && cls === 's-active') cls = 's-done';
  return cls;
}
function partialSegmentsHtml(j, booked, shipped, opts) {
  // "Ready" is whatever finished stock is sitting on the shelf but hasn't
  // shipped yet. QC's confirmed delivered_cartons_qty wins whenever it's
  // set — including before the job has formally reached Pasting/Ready
  // (a batch can be QC'd and set aside early while the rest of the job
  // is still mid-production) — falling back to Pasting's own running
  // total (pasted_cartons_qty) only if QC hasn't signed off yet.
  // Subtract shipped so a full delivery doesn't double-count.
  const stage = j && j.stage_index || 0;
  const readyTotal = stage >= 6 ? readyCartonsTotal(j) : earlyReadyTotal(j);
  const ready = Math.max(0, readyTotal - shipped);
  // In-process = cartons still being produced.
  //   Once Pasting forwards the job to Ready (stage >= 6), the operator
  //   has decided the final qty — the gap between booked and that final
  //   qty is scrap / waste, not still-in-production. So in-process = 0
  //   once the job is at Ready or later.
  //   While the job is still in production (stage < 6), what's left is
  //   what's booked minus what's already shipped and what's staged ready.
  const inProcess = (stage >= 6)
    ? 0
    : Math.max(0, (booked || 0) - shipped - ready);
  // Use the shared .badge base class + the same font-weight / letter-
  // spacing / color palette as the group badges so DELIVERED / READY /
  // IN PROCESS chips are visually identical everywhere they appear —
  // group tile, normal job tile (admin + client). One consistent size
  // across the whole app.
  const pill = (txt, bg, fg) => `<span class="badge" style="background:${bg};color:${fg || '#fff'};font-weight:800;letter-spacing:0.04em;white-space:nowrap;">${txt}</span>`;
  let out = pill(`DELIVERED - ${shipped.toLocaleString()}`, 'var(--bf-delivered)', 'var(--bf-delivered-text)');
  // Once something has shipped, the Ready cartons still on the shelf say "left" (owner, 2026-11-26).
  // opts.waste (the Dispatch Incharge): a red "Wasted" joined to the right end of the green READY chip.
  if (ready > 0) {
    const readyTxt = `READY - ${ready.toLocaleString()}${shipped > 0 ? ' LEFT' : ''}`;
    out += ` ` + ((opts && opts.waste && shipped > 0)
      ? `<span style="display:inline-flex;align-items:stretch;white-space:nowrap;vertical-align:middle;"><span class="badge" style="background:#16a34a;color:#fff;font-weight:800;letter-spacing:0.04em;border-radius:20px 0 0 20px;">${readyTxt}</span><span class="badge" role="button" tabindex="0" onclick="event.stopPropagation();${opts.waste}" title="Waste some or all of these Ready cartons" style="background:#dc2626;color:#fff;font-weight:800;letter-spacing:0.03em;border-radius:0 20px 20px 0;cursor:pointer;padding-left:7px;padding-right:9px;border-left:1px solid rgba(255,255,255,.55);">Wasted</span></span>`
      : pill(readyTxt, '#16a34a'));
  }
  if (inProcess > 0) out += ` ` + pill(`IN PROCESS - ${inProcess.toLocaleString()}`, '#2563eb');
  return out;
}
function dateRangeBounds(preset) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayMon = today.getDay() === 0 ? 7 : today.getDay(); // Mon=1..Sun=7
  const weekStart = new Date(today); weekStart.setDate(today.getDate() - (dayMon - 1));
  const addDays = (d, n) => { const c = new Date(d); c.setDate(d.getDate() + n); return c; };
  switch (preset) {
    case 'today':      return { from: today, to: addDays(today, 1) };
    case 'this-week':  return { from: weekStart, to: addDays(weekStart, 7) };
    case 'last-week':  return { from: addDays(weekStart, -7), to: weekStart };
    case 'past-7':     return { from: addDays(today, -6), to: addDays(today, 1) };
    case 'this-month': return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: new Date(now.getFullYear(), now.getMonth()+1, 1) };
    case 'last-month': return { from: new Date(now.getFullYear(), now.getMonth()-1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1) };
    case 'past-30':    return { from: addDays(today, -29), to: addDays(today, 1) };
    case 'this-year':  return { from: new Date(now.getFullYear(), 0, 1), to: new Date(now.getFullYear()+1, 0, 1) };
    case 'last-year':  return { from: new Date(now.getFullYear()-1, 0, 1), to: new Date(now.getFullYear(), 0, 1) };
  }
  return null;
}
// Resolve a report's own {dateRange preset, custom dfrom, custom dto} into
// millisecond bounds, reusing the same preset table dateRangeBounds()
// already computes for the Jobs tab's own #date-filter — so "This month"
// means the same window everywhere it appears. Returns null for "All
// time" (no preset, no custom dates set).
function resolveDateFilterBounds(preset, dfrom, dto) {
  if (preset === 'custom') {
    const from = dfrom ? new Date(dfrom + 'T00:00:00').getTime() : null;
    const to   = dto   ? new Date(dto   + 'T23:59:59').getTime() : null;
    if (from === null && to === null) return null;
    return { from, to };
  }
  if (!preset) return null;
  const b = dateRangeBounds(preset);
  return b ? { from: b.from.getTime(), to: b.to.getTime() - 1 } : null;
}
// Human label for a {dateRange preset, dfrom, dto} triple — used on print
// headers in place of raw From/To, since a preset (e.g. "This month")
// leaves dfrom/dto empty.
function dateRangeLabel(preset, dfrom, dto) {
  if (!preset) return 'All time';
  if (preset === 'custom') return `${fmtDMY(dfrom) || '(any)'} to ${fmtDMY(dto) || '(any)'}`;
  const labels = { 'today':'Today', 'this-week':'This week', 'last-week':'Last week', 'past-7':'Past 7 days', 'this-month':'This month', 'last-month':'Last month', 'past-30':'Past 30 days', 'this-year':'This year', 'last-year':'Last year' };
  return labels[preset] || preset;
}
// Shared "date filter" control markup — the same preset dropdown (All
// time / This week / … / Custom range…) the Jobs tab's own #date-filter
// uses, for a report that keeps its own state object instead of the
// global filterDateRange/filterDateFrom/filterDateTo. idPrefix must be
// unique per report (e.g. "sr" for Sale Report, "pr" for Products).
function dateFilterToolbarHtml(idPrefix, preset, dfrom, dto, onPresetFn, onCustomFn, simple) {
  // simple = the standard report picker (Today / This Week / This Month / All Time / Custom range)
  const simpleOpts = [['today','Today'],['this-week','This Week'],['this-month','This Month'],['','All Time'],['custom','Custom range\u2026']]
    .map(([v, l]) => `<option value="${v}"${preset===v?' selected':''}>${l}</option>`).join('');
  return `
    <div class="jr-f jr-f--bare">
      <div class="dash-flbl">${simple ? 'Period' : 'Date'}</div>
      <select class="filter" id="${idPrefix}-date-range" onchange="${onPresetFn}(this.value)">
        ${simple ? simpleOpts : `<option value="">All time</option>
        <option value="this-week"${preset==='this-week'?' selected':''}>This week</option>
        <option value="last-week"${preset==='last-week'?' selected':''}>Last week</option>
        <option value="past-7"${preset==='past-7'?' selected':''}>Past 7 days</option>
        <option value="this-month"${preset==='this-month'?' selected':''}>This month</option>
        <option value="last-month"${preset==='last-month'?' selected':''}>Last month</option>
        <option value="past-30"${preset==='past-30'?' selected':''}>Past 30 days</option>
        <option value="this-year"${preset==='this-year'?' selected':''}>This year</option>
        <option value="last-year"${preset==='last-year'?' selected':''}>Last year</option>
        <option value="custom"${preset==='custom'?' selected':''}>Custom range&hellip;</option>`}
      </select>
    </div>
    <span id="${idPrefix}-date-custom" class="jr-custom" style="display:${preset==='custom'?'inline-flex':'none'};gap:6px;align-items:center;">
      <input type="date" id="${idPrefix}-dfrom" class="filter" value="${dfrom||''}" onchange="${onCustomFn}()" style="padding:6px;">
      <span style="color:var(--text2);font-size:12px;">to</span>
      <input type="date" id="${idPrefix}-dto" class="filter" value="${dto||''}" onchange="${onCustomFn}()" style="padding:6px;">
    </span>`;
}
// Best available "when was this delivered" timestamp — the Delivered
// stage's own stamp, falling back to the latest recorded shipment date.
// Shared by the Sale Report and the Product Rate tab's date filter so
// "This month" means the same window in both places.
function jobDeliveredAnchorMs(j) {
  const lastStageIdx = STAGES.length - 1;
  const stageRec = j.stages && j.stages[lastStageIdx];
  let refMs = NaN;
  if (stageRec && stageRec.at) refMs = new Date(stageRec.at).getTime();
  if (!isFinite(refMs) && stageRec && stageRec.time) {
    const m = String(fmtStageTime(stageRec.time)).match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
    if (m) refMs = new Date(+m[3], +m[2]-1, +m[1], +(m[4]||0), +(m[5]||0)).getTime();
  }
  const deliveriesList = Array.isArray(j.deliveries) ? j.deliveries : [];
  if (!isFinite(refMs) && deliveriesList.length) {
    const stamps = deliveriesList.map(deliveryEntryMs).filter(n => isFinite(n));
    if (stamps.length) refMs = Math.max(...stamps);
  }
  return isFinite(refMs) ? refMs : null;
}
// Best-effort localStorage persistence for a report's own filter state —
// so leaving a report (switching tabs, or a page reload) and coming back
// doesn't reset whatever date range / search / sort was set. Wrapped in
// try/catch since localStorage can throw (private browsing, quota, etc.).
// A report's search / filters / sort live in its state object for as long as the page is open (switching tabs or
// reports keeps them) and reset when the page is refreshed - so nothing is written to localStorage any more.
function loadPersistedFilters(key, defaults) {
  try { localStorage.removeItem('fin-filters-' + key); } catch (e) {}   // drop values saved by older versions
  return { ...defaults };
}
function persistFilters(key, state) { /* in-memory only */ }
function parseLocalDate(s) {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}
function inDateRange(j) {
  if (!filterDateRange) return true;
  // When a stage filter is also active, the date range refers to WHEN THE
  // JOB REACHED THAT STAGE (stages[i].at), not when the job card was
  // originally issued. So "This week + Printing" reads as "jobs that
  // moved to Printing this week and are still at Printing" -- which is
  // what a PM actually wants when filtering "what's currently in this
  // stage from this period". Falls back to dateissued if the stage's
  // timestamp is missing (older jobs before per-stage timestamps
  // shipped, or a stage that was skipped without stamping).
  let anchor = null;
  if (filterStage) {
    const stIdx = STAGES.indexOf(filterStage);
    const stAt = stIdx >= 0 && j.stages && j.stages[stIdx] ? j.stages[stIdx].at : null;
    if (stAt) {
      const d = new Date(stAt);
      if (!isNaN(d)) anchor = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
  }
  const issued = anchor || parseLocalDate(j.dateissued);
  if (!issued) return false;
  if (filterDateRange === 'custom') {
    const from = parseLocalDate(filterDateFrom);
    const to   = parseLocalDate(filterDateTo);
    if (from && issued < from) return false;
    if (to) { const end = new Date(to); end.setDate(end.getDate() + 1); if (issued >= end) return false; }
    return true;
  }
  const b = dateRangeBounds(filterDateRange);
  return b && issued >= b.from && issued < b.to;
}
function esc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// Format any date-ish value as dd/mm/yyyy. Handles:
//   - plain 'YYYY-MM-DD'      → '22/05/2026' (no timezone conversion)
//   - ISO with time            → '22/05/2026'
//   - JS Date / parseable str  → '22/05/2026'
// Empty / unparsable input returns '' (or '—' when forDash=true).
// One central place so the whole app reads dd/mm/yyyy without each call
// site needing its own locale logic.
function fmtDMY(d, forDash) {
  if (!d) return forDash ? '—' : '';
  const s = String(d).trim();
  // Plain YYYY-MM-DD — parse without timezone shift so 2026-05-22 stays 22/05.
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const dt = new Date(s);
  if (isNaN(dt)) return s;
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${dt.getFullYear()}`;
}

// YYYY-MM-DD of a Date in the user's LOCAL timezone. Never use
// toISOString().slice(0,10) for calendar dates — toISOString is UTC, so in
// Pakistan (UTC+5) every evening after 19:00 it returns YESTERDAY's date
// (job Date Issued defaulted to the wrong day, "today" filters missed
// today's rows, date-range pickers were shifted a day, etc.).
function localDateISO(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${dt.getFullYear()}-${mm}-${dd}`;
}

// Same as fmtDMY but appends hh:mm (24-hour). For transaction timestamps,
// audit log entries, etc. where the time-of-day matters.
function fmtDMYT(d) {
  if (!d) return '';
  const dt = new Date(d);
  if (isNaN(dt)) return String(d);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const HH = String(dt.getHours()).padStart(2, '0');
  const MM = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${dt.getFullYear()} ${HH}:${MM}`;
}

// A stage-log time, shown on a 12-hour clock. The stored string stays as it is
// (parseStageTime and the reports read it back), this only re-reads the HH:MM
// on the end of the normalized value.
function fmtStageTime12(sVal) {
  const norm = fmtStageTime(sVal);
  const m = String(norm).match(/^(\d{2}\/\d{2}\/\d{4})\s+(\d{2}):(\d{2})$/);
  if (!m) return norm;
  const h24 = parseInt(m[2], 10);
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${m[1]} ${String(h).padStart(2, '0')}:${m[3]} ${h24 < 12 ? 'AM' : 'PM'}`;
}

// Same as fmtDMYT, on a 12-hour clock: "23/09/2026 04:39 PM". For the log
// screens - the Activity Log and the History panels - which people read as a
// record of when someone did something, and read that in am/pm.
function fmtDMYT12(d) {
  if (!d) return '';
  const dt = new Date(d);
  if (isNaN(dt)) return String(d);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${dt.getFullYear()} ${fmtTime12(dt)}`;
}
// A stored "HH:MM" (line clearance times, ...) on the 12-hour clock: "14:05" -> "02:05 PM" (owner, 2026-11-13:
// 12-hour across the app). Blank stays blank; anything else is shown as it is.
function hm12(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return String(t || '');
  const h24 = +m[1];
  return `${String(h24 % 12 || 12).padStart(2, '0')}:${m[2]} ${h24 < 12 ? 'AM' : 'PM'}`;
}
// "04:39 PM". Midnight reads 12:00 AM and noon 12:00 PM, not 00:00 / 12:00.
function fmtTime12(d) {
  const dt = (d instanceof Date) ? d : new Date(d);
  if (isNaN(dt)) return '';
  const h24 = dt.getHours();
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  const MM = String(dt.getMinutes()).padStart(2, '0');
  return `${String(h).padStart(2, '0')}:${MM} ${h24 < 12 ? 'AM' : 'PM'}`;
}

// Normalize a stage-time string for display. New entries write dd/mm/yyyy HH:MM
// via fmtDMYT, but old (delivered before the format change) jobs have strings
// like "05/05/2026, 3:53:00 pm" from the en-PK locale formatter. We detect
// those and convert in place so the on-screen Jobs Report and stage log read
// consistently. Anything unparseable falls back to the original string.
function fmtStageTime(s) {
  if (!s) return '';
  const str = String(s).trim();
  // Already in the new format (dd/mm/yyyy HH:MM with no comma or am/pm)? Leave it.
  if (/^\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}$/.test(str)) return str;
  // en-PK legacy: "d/m/yyyy, h:mm:ss am/pm" (seconds optional).
  const m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)$/i);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = m[2].padStart(2, '0');
    let h = parseInt(m[4], 10);
    const ampm = m[6].toLowerCase();
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    return `${dd}/${mm}/${m[3]} ${String(h).padStart(2,'0')}:${m[5]}`;
  }
  // Anything else (ISO, Date object, etc.) — let fmtDMYT have a go.
  const dt = new Date(str);
  if (!isNaN(dt)) return fmtDMYT(dt);
  return str;
}
function showSaving(on) { document.getElementById('save-indicator').style.opacity = on ? '1' : '0'; }

// ── Global double-click guard for modal Save / Issue / Remove buttons ──
// Store keeper occasionally taps the Save button twice — before this
// guard that would fire the API call twice, doubling stock movements.
// Now: on the first click, disable the button for a short window; if
// the modal closes (which happens on every success path), the button
// disappears with it. If the request errors, the timeout re-enables
// the button so the store keeper can retry. Cancel / plain btn stays
// clickable — only primary / danger / success (i.e. commit-flavoured)
// buttons are gated. Opt out per-button with data-no-double-guard="1".
document.addEventListener('click', (e) => {
  const btn = e.target && e.target.closest && e.target.closest(
    '.btn-primary, .btn-danger, .btn-success, .btn-low-stock, .btn-waiting'
  );
  if (!btn) return;
  if (btn.disabled) return;
  if (btn.dataset && btn.dataset.noDoubleGuard === '1') return;
  // Only guard buttons INSIDE a modal / dialog — regular in-page action
  // buttons (Refresh, filter chips, etc.) stay freely clickable.
  if (!btn.closest('.modal, .dlg-box, .modal-card, .split-table')) return;
  // IMPORTANT: disable in a microtask/setTimeout, NOT synchronously in
  // this handler. Bubble-phase means the button's inline onclick has
  // already fired — but setting .disabled here can still trip form-
  // submission edge cases in some browsers. Defer to next tick so the
  // first click's handler completes cleanly, then subsequent clicks
  // hit the disabled state.
  setTimeout(() => {
    if (!btn.isConnected) return;
    btn.disabled = true;
    setTimeout(() => { if (btn.isConnected) btn.disabled = false; }, 4000);
  }, 0);
});
function notify(msg) {
  const el = document.getElementById('notif');
  el.textContent = msg; el.classList.add('show');
  setTimeout(()=>el.classList.remove('show'), 2500);
}

