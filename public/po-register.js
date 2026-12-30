// ── PO Register tab (owner, 2026-12-14) ─────────────────────────────────────────────────────────────────────────────
// The PM writes each PO line as it comes: company, product, P.O. No., PO qty, delivery date. One sub-tab per company
// (a short name: "Global Pharmaceuticals" is "Global Pharma"; the PM can rename a tab), plus All. "Make Job Card" opens
// a new job card filled like Duplicate - from the product's latest job card - with the P.O. No., PO qty and delivery
// date in; the job card then belongs to that line. Colours: white = no job card yet, blue = job card made, yellow =
// partly delivered (the app's usual rule), green = delivered; a delivery date that has passed before delivery is red.
// Many lines share one P.O. No. (they show together). One PO line has ONE job card (owner, 2026-12-22 - no splits; a
// line that got two by mistake says so in red until the extra job card is deleted).
// A job card made without a PO line shows here by itself; one with no P.O. No. is under "No PO number", where the PM
// writes it and it goes onto the job card. Every job shows, the old delivered ones too (owner, 2026-12-15) - green, last.
// The PM Register is joined in here (owner, 2026-12-22 - "we dont need many reports ... both data in one tab and one
// view"): each line also shows the Printed UC qty, its delivery (partial / final), Wastage, Unrecorded, and the tick
// for the Transfer/Dispatch Note; Period and Print are on top.
// Owner, 2026-12-22 (later): "PM checked" is Billing now and is read in the Status column. Newest on top. A PO line with no job card is delivered from an older job card: the delivery's PO No. (picked
// in the job card's delivery form) with the same company and product gives that delivery to this line - see poAllot.
// One PO and product is one row, however many job cards, deliveries or invoices it has (owner, 2026-12-26), at its latest
// delivery's date; not delivered yet, at the PO's date - poJoinLines. A job card with no P.O. No. still has a row per delivery.
// Server side: po-register-routes.js. Uses the page's helpers (api, esc, fmtDMY, openModal, closeModal, notify,
// confirmDialog, promptDialog, showSaving, jobs, isDone, isPartialDelivery, totalDeliveredCartons, openEdit, openAdd,
// openDuplicateJob, localDateISO) and the PM Register's (pmcRows, pmcCanOrder, pmcOrderCanEdit, pmcState,
// pmcOrderCellHtml, openDeliveryForm, deliveryEntryMs, ordinalOf, reportPeriodOptions, periodToDateRange).
'use strict';

const PO_BRAND = '#9b2743';
const PO_STATUS = {
  open:    { label: 'No job card yet',  fg: '#475569', chip: '#f1f5f9' },
  made:    { label: 'Job card made',    fg: '#1d4ed8', chip: '#dbeafe' },
  partial: { label: 'Partly delivered', fg: '#a16207', chip: '#fef08a' },
  done:    { label: 'Delivered',        fg: '#15803d', chip: '#bbf7d0' },
};
const PO_FILTERS = [
  ['all', 'All'], ['open', 'No job card yet'], ['made', 'Job card made'], ['billing', 'Billing'],
  ['partial', 'Partly delivered'], ['done', 'Delivered'], ['late', 'Past delivery date'], ['nopo', 'No PO number'],
];

const po = {
  entries: [], from: null, shortMap: {}, canEdit: false, loaded: false, loading: false, err: '',
  tab: (() => { try { return localStorage.getItem('sa_po_tab') || 'all'; } catch (e) { return 'all'; } })(),
  filter: 'all', type: 'all', q: '', period: 'all', dfrom: '', dto: '',
};

// ── names ──
function poNorm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }
// Owner, 2026-12-14: "Global Pharmaceuticals" -> "Global Pharma", "Global Pakistan" -> "Global Pak",
// "Ferozsons Laboratories" -> "Ferozsons"; (Pvt) / Ltd / Limited and the like are left off.
function poAutoShort(full) {
  const orig = String(full == null ? '' : full).replace(/\s+/g, ' ').trim();
  let s = orig
    .replace(/\((pvt|private)\.?\)/ig, ' ')
    .replace(/\b(pvt|private|limited|ltd|llc|inc|co|company)\b\.?/ig, ' ')
    .replace(/\bpharma(ceuticals?)?\b/ig, 'Pharma')
    .replace(/\bpakistan\b/ig, 'Pak')
    .replace(/\b(laborator(y|ies)|labs?)\b\.?/ig, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.&\-]+|[\s,.&\-]+$/g, '');
  return s || orig;
}
function poShort(full) { return po.shortMap[poNorm(full)] || poAutoShort(full); }
function poTabKey(full) { return poNorm(poShort(full)); }
function poNum(v) { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; }
function poFmt(n) { return (Math.round(n * 100) / 100).toLocaleString(); }
function poToday() { return typeof localDateISO === 'function' ? localDateISO() : new Date().toISOString().slice(0, 10); }
// A PO line's date (owner, 2026-12-22): its PO Date, else the day it was written.
function poDayOf(ts) { const d = ts ? new Date(ts) : null; return d && !isNaN(d) ? (typeof localDateISO === 'function' ? localDateISO(d) : d.toISOString().slice(0, 10)) : ''; }
function poDateOf(e) { return (e && (e.po_date || poDayOf(e.created_at))) || ''; }

// Batch No. (owner, 2026-12-30: "when two jobs have different batch no. then they should have separate rows"): a PO
// line's own, else its job card's. Two batches written and not the same are two orders; one not written fits either.
function poBatchKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
function poSameBatch(a, b) { const x = poBatchKey(a), y = poBatchKey(b); return !x || !y || x === y; }
function poRowBatch(r) {
  if (r.kind === 'entry' && String(r.e.batch_no || '').trim()) return String(r.e.batch_no).trim();
  const j = (r.jobs || []).find(x => x && String(x.bno || '').trim());
  return j ? String(j.bno).trim() : '';
}

// ── the rows: PO lines with their job card, then job cards with no PO line ──
function poJobsAll() {
  return (typeof jobs !== 'undefined' && Array.isArray(jobs)) ? jobs.filter(j => j && !j.deleted_at && !isProofJob(j)) : [];
}
function poRows() {
  const all = poJobsAll();
  const byId = new Map(all.map(j => [Number(j.id), j]));
  const taken = new Set();
  const rows = po.entries.map(e => {
    const ids = (Array.isArray(e.job_ids) ? e.job_ids : []).map(Number).filter(id => byId.has(id) && !taken.has(id));
    ids.forEach(id => taken.add(id));
    return { kind: 'entry', id: 'e' + e.id, e, jobs: ids.map(id => byId.get(id)) };
  });
  // A job card made the usual way, same company, product and P.O. No., belongs to a line that has none yet (one job
  // card per line - a second one shows by itself).
  for (const r of rows) {
    if (!r.e.po_no || r.jobs.length) continue;
    const j = all.find(x => !taken.has(Number(x.id)) && poNorm(x.ref) === poNorm(r.e.po_no) && poNorm(x.client) === poNorm(r.e.company) && poNorm(x.name) === poNorm(r.e.product)
      && poSameBatch(x.bno, r.e.batch_no));
    if (j) { r.jobs.push(j); taken.add(Number(j.id)); }
  }
  for (const j of all) {
    if (taken.has(Number(j.id))) continue;
    rows.push({ kind: 'job', id: 'j' + j.id, j, jobs: [j] });
  }
  // The PM Register's facts per job (wastage, unrecorded) - only jobs billed or delivered have them.
  let pm = new Map();
  try { if (typeof pmcRows === 'function') pm = new Map(pmcRows().map(x => [Number(x.j.id), x])); } catch (e) { pm = new Map(); }
  poAllot(rows, pm);
  for (const r of rows) poFill(r, pm);
  // A job card with no PO line whose every delivery went to PO lines has nothing of its own to show.
  return rows.filter(r => !(r.kind === 'job' && r.gave && !r.ships.length && isDone(r.j)));
}
// Which row each delivery (and each job in Billing) belongs to: the PO line of the same company, product and P.O. No. as
// the delivery's own PO No., else its job card's row. Two lines with the same three: the first fills up before the next.
function poAllot(rows, pm) {
  const key = (c, p, n) => [c, p, n].map(poNorm).join('|');
  const lines = new Map();
  for (const r of rows) {
    r.ships = []; r.waiting = []; r.gave = false; r.adopted = [];
    if (r.kind !== 'entry' || !poNorm(r.e.po_no)) continue;
    const k = key(r.e.company, r.e.product, r.e.po_no);
    if (!lines.has(k)) lines.set(k, []);
    lines.get(k).push(r);
  }
  const got = r => r.ships.reduce((a, s) => a + s.cartons, 0);
  const target = (home, j, poNo, batch) => {
    const same = (poNorm(poNo) ? (lines.get(key(j.client, j.name, poNo)) || []) : []).filter(r => poSameBatch(poRowBatch(r), batch));
    if (!same.length || same.includes(home)) return home;
    return same.find(r => got(r) < poNum(r.e.po_qty)) || same[same.length - 1];
  };
  const ships = [];
  for (const home of rows) for (const j of home.jobs) {
    for (const d of (Array.isArray(j.deliveries) ? j.deliveries : [])) if (d && !isShadeShipment(j, d)) ships.push({ home, j, d, ms: deliveryEntryMs(d), cartons: poNum(d.cartons) });
  }
  ships.sort((a, b) => (isFinite(a.ms) ? a.ms : 0) - (isFinite(b.ms) ? b.ms : 0));
  // 1st / 2nd, partial / final is the job card's own count (owner, 2026-12-22), on whichever PO each delivery went: the
  // last delivery of a delivered job is its final one.
  const ofJob = new Map();
  for (const s of ships) { if (!ofJob.has(s.j)) ofJob.set(s.j, []); ofJob.get(s.j).push(s); }
  for (const [j, l] of ofJob) l.forEach((s, i) => { s.no = i + 1; s.count = l.length; s.final = isDone(j) && i === l.length - 1; });
  for (const s of ships) { const t = target(s.home, s.j, s.d.po_no || (s.home.kind === 'job' ? s.j.ref : ''), s.j.bno || s.d.batch_no); s.to = t; if (t !== s.home) s.home.gave = true; t.ships.push(s); }
  // A finished job card with no PO line of its own, all of it delivered on one PO line: its Printed UC and Wastage go there.
  for (const home of rows) {
    if (home.kind !== 'job' || !home.gave || home.ships.length || !isDone(home.j)) continue;
    const to = new Set(ships.filter(s => s.home === home).map(s => s.to));
    if (to.size === 1) [...to][0].adopted.push(home.j);
  }
  for (const home of rows) for (const j of home.jobs) {
    const x = pm.get(Number(j.id));
    if (!x || !isPmChecked(j)) continue;
    const draft = (j.delivery_draft && typeof j.delivery_draft === 'object') ? j.delivery_draft : {};
    target(home, j, draft.po_no, j.bno || draft.batch_no).waiting.push(x);
  }
}
// The PO Qty less the company's tolerance: a line without its own job card is delivered from there, as a job is.
function poEnough(r) {
  const qty = poNum(r.qty);
  if (!(qty > 0)) return 0;
  const band = typeof jobTolBand === 'function' ? jobTolBand({ client: r.company, qty: r.qty }) : null;
  return band ? band.lo : qty;
}
// Deliveries put together as one: all of one PO and product.
function poOneShip(list) {
  const parts = list.flatMap(s => s.parts || [s]);
  const last = parts.reduce((a, s) => (isFinite(s.ms) && !(a.ms >= s.ms) ? s : a), parts[0]);
  return { ...last, parts, cartons: parts.reduce((a, s) => a + s.cartons, 0) };
}
function poShipJobs(s) { return [...new Set((s.parts || [s]).map(x => x.j))]; }
// A MIL product's row: its job cards are stock for many POs, so only the PO's own quantity says partial (owner, 2026-12-27).
function poIsMil(r) { return r.jobs.some(j => isMilJobRow(j)) || r.ships.some(s => isMilJobRow(s.j)); }
function poFill(r, pm) {
  const src = r.kind === 'entry'
    ? { company: r.e.company, product: r.e.product, po_no: r.e.po_no, qty: r.e.po_qty, date: r.e.delivery_date || '' }
    : { company: r.j.client, product: r.j.name, po_no: r.j.ref, qty: r.j.qty, date: r.j.po_due_date || r.j.deadline || '' };
  Object.assign(r, src);
  r.po_no = String(r.po_no || '').trim();
  r.delivered = r.ships.reduce((a, s) => a + s.cartons, 0);
  const qty = poNum(r.qty);
  if (!r.jobs.length) {
    const enough = poEnough(r);
    r.status = r.ships.length ? (!enough || r.delivered >= enough ? 'done' : 'partial') : r.waiting.length ? 'made' : 'open';
  } else if (r.jobs.every(j => isDone(j)) || (qty > 0 && r.delivered >= (poIsMil(r) ? poEnough(r) : qty))) r.status = 'done';
  else if (poIsMil(r) && !(qty > 0) && r.delivered > 0) r.status = 'done';   // stock delivered with no PO Qty to be short of
  else if (r.delivered > 0 || (!r.gave && r.jobs.some(j => isPartialDelivery(j) || isDone(j)))) r.status = 'partial';
  else r.status = 'made';
  r.late = r.status !== 'done' && !!r.date && r.date < poToday();
  r.tab = poTabKey(r.company);
  // From the PM Register.
  const facts = [...r.jobs, ...r.adopted];
  r.pm = facts.map(j => pm.get(Number(j.id))).filter(Boolean);
  r.uc = facts.reduce((a, j) => a + poNum(j.cartonqty), 0);
  r.wastage = r.pm.reduce((a, x) => a + (+x.wastage || 0), 0);
  r.missing = r.pm.reduce((a, x) => a + (+x.missing || 0), 0);
  r.missingSheets = r.pm.reduce((a, x) => a + ((x.missing && parseFloat(x.j.ups) > 0) ? x.missing / parseFloat(x.j.ups) : 0), 0);
  // Extra: the job tile's amber chip - more Ready / delivered than the issued sheets, wastage and ups say (owner, 2026-12-23).
  r.extra = 0; r.extraSheets = 0; r.extraJob = null;
  for (const j of facts) {
    let m = null; try { m = typeof jobMissingQty === 'function' ? jobMissingQty(j) : null; } catch (e) { m = null; }
    if (!m || m.state !== 'extra') continue;
    r.extra += Math.round(-m.missing); r.extraSheets += -m.missingSheets;
    if (!r.extraJob) r.extraJob = j.id;
  }
}
function poIsoDay(v) { const s = String(v || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }
// When a row was written: the PO line's own time, else its newest job card's.
function poWhen(r) {
  const t = v => { const n = Date.parse(v || ''); return Number.isFinite(n) ? n : 0; };
  if (r.kind === 'entry') return t(r.e.created_at) || 1e15 + r.e.id;
  return Math.max(0, ...r.jobs.map(j => t(j.created_at) || Number(j.id)));
}
// What the table shows: one line per delivery at the delivery's date, and one for what is still to go (or not started)
// at the PO's date - then poJoinLines puts those of one PO and product together. The row's own figures (Printed UC,
// Wastage, Unrecorded) are on one of them only - the last.
function poLines(rows) {
  const out = [];
  for (const r of rows) {
    const own = r.kind === 'entry' ? poIsoDay(poDateOf(r.e)) : (poIsoDay(poMadeOf(r.j)) || poDayOf(r.j.created_at));
    const rowBatch = poRowBatch(r);
    const mine = r.ships.map(s => ({ ...r, row: r, ship: s, waiting: [], late: false,
      day: (isFinite(s.ms) && s.ms ? poDayOf(s.ms) : '') || own, po_no: (r.kind === 'job' && String(s.d.po_no || '').trim()) || r.po_no,
      batch: String(s.j.bno || s.d.batch_no || rowBatch || '').trim() }));
    if (!mine.length || r.status !== 'done' || r.waiting.length) {
      const at = r.status === 'done' && !r.waiting.length && r.jobs.length ? poDayOf(((r.jobs[0].stages || {})[7] || {}).at) : '';
      mine.push({ ...r, row: r, ship: null, togo: true, day: at || own, batch: rowBatch });   // an old delivered job with no delivery list: the day it was closed
    }
    mine.forEach((l, i) => { l.lineId = r.id + '-' + i; l.first = i === 0; if (i < mine.length - 1) { l.uc = 0; l.wastage = 0; l.missing = 0; l.missingSheets = 0; l.extra = 0; l.extraSheets = 0; } });
    out.push(...mine);
  }
  return poJoinLines(out);
}
// One line per PO and product (owner, 2026-12-26): every job card, delivery and invoice of one company, product and
// P.O. No. together, with what is still to go; another product on the same PO is its own line. A line with no P.O. No.
// stays as it is. PO Qty: the PO line's own, else the job cards' (poWholeQty).
// Each batch its own line (owner, 2026-12-30); a line with no batch written joins the one batch there is - with two or
// more batches it stays by itself.
function poSplitByBatch(g) {
  const named = new Map(), blank = [];
  for (const l of g) {
    const b = poBatchKey(l.batch);
    if (!b) { blank.push(l); continue; }
    if (!named.has(b)) named.set(b, []);
    named.get(b).push(l);
  }
  const parts = [...named.values()];
  if (parts.length <= 1) return [g];
  if (blank.length) parts.push(blank);
  return parts;
}
function poJoinLines(lines) {
  const by = new Map();
  for (const l of lines) {
    if (!l.po_no) continue;
    const k = [l.company, l.product, l.po_no].map(poNorm).join('|');
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(l);
  }
  const drop = new Set(), joined = new Map();
  // The batches of one PO and product are kin: their rows stay together (owner, 2026-12-30: "different rows but attached").
  const parts = [];
  for (const [k, g] of by) { const p = poSplitByBatch(g); if (p.length > 1) g.forEach(l => { l.kin = k; }); parts.push(...p); }
  for (const g of parts) {
    if (g.length < 2) continue;
    const rows = [...new Set(g.map(l => l.row))];
    const entries = rows.filter(x => x.kind === 'entry');
    const ships = g.filter(l => l.ship).map(l => l.ship).sort((a, b) => (isFinite(a.ms) ? a.ms : 0) - (isFinite(b.ms) ? b.ms : 0));
    const ship = ships.length > 1 ? poOneShip(ships) : ships[0] || null;
    const base = g.find(l => l.kind === 'entry') || g.find(l => poDueOf(l)) || g[0];
    const from = entries.length ? entries : rows;   // whose quantities make the PO Qty
    const whole = !entries.length && poWholeQty(rows.map(x => poNum(x.qty)), rows.reduce((a, x) => a + (x.uc || x.delivered), 0));
    const qty = whole ? poNum(rows[0].qty) : from.reduce((a, x) => a + poNum(x.qty), 0);
    const add = f => g.reduce((a, l) => a + (l[f] || 0), 0);
    const delivered = ship ? ship.cartons : 0;
    const status = rows.every(x => x.status === 'done') || (qty > 0 && delivered >= (rows.some(poIsMil) ? poEnough({ company: base.company, qty }) : qty)) ? 'done'
      : delivered > 0 || rows.some(x => x.status === 'partial' || x.status === 'done') ? 'partial'
      : rows.some(x => x.status === 'made') ? 'made' : 'open';
    const date = poDueOf(base) || rows.map(x => x.date).filter(Boolean).sort().pop() || '';
    const shipDays = g.filter(l => l.ship).map(l => l.day).sort();
    joined.set(g[0], { ...base, lineId: g[0].lineId, from, entries: entries.map(x => x.e), ship, ships, delivered, status, date,
      batch: (g.find(l => poBatchKey(l.batch)) || {}).batch || '',
      qty: qty ? String(qty) : base.qty, qtyWhole: whole, togo: g.some(l => !l.ship), waiting: g.flatMap(l => l.waiting),
      jobs: [...new Set(rows.flatMap(x => x.jobs))], pm: rows.flatMap(x => x.pm),
      late: status !== 'done' && !!date && date < poToday(), day: shipDays.length ? shipDays.pop() : base.day, days: g.map(l => l.day),
      uc: add('uc'), wastage: add('wastage'), missing: add('missing'), missingSheets: add('missingSheets'), extra: add('extra'), extraSheets: add('extraSheets'),
      extraJob: (g.find(l => l.extra) || {}).extraJob || null });
    g.slice(1).forEach(l => drop.add(l));
  }
  return lines.filter(l => !drop.has(l)).map(l => joined.get(l) || l);
}
function poMatches(r, f) {
  if (f === 'all') return true;
  if (f === 'late') return r.late;
  if (f === 'nopo') return !r.po_no;
  if (f === 'billing') return r.waiting.length > 0;
  return r.status === f;
}
function poInPeriod(r) {
  if (!po.dfrom && !po.dto) return true;
  // A PO delivered on several days is in the period of each of them.
  return (r.days || [r.day]).some(day => !!day && (!po.dfrom || day >= po.dfrom) && (!po.dto || day <= po.dto));
}
// Type (owner, 2026-12-22): Box / Labels / Leaflets by the product's name, the Sale Report's own rule and list.
function poInType(r) { return po.type === 'all' || saleReportTabFor({ name: r.product }) === po.type; }
function poInTab(r) { return (po.tab === 'all' || r.tab === po.tab) && poInType(r) && poInPeriod(r); }

// ── loading ──
async function poLoad() {
  if (po.loading) return;
  po.loading = true;
  try {
    const d = await api('GET', '/api/po-register');
    po.sign = JSON.stringify(d);
    po.entries = d.entries || []; po.from = d.from || null; po.shortMap = d.short_names || {};
    po.canEdit = !!d.can_edit; po.loaded = true; po.err = '';
  } catch (e) { po.err = e.message || 'Could not load the PO Register'; }
  po.loading = false;
}
async function enterPoRegister() {
  poRender();
  const drawn = po.loaded && !po.err && jobsArchive ? po.sign : null, had = jobs;
  try { if (typeof fetchJobsSynced === 'function' && typeof jobsSyncAt !== 'undefined' && jobsSyncAt) await fetchJobsSynced(false); } catch (e) { /* the list on hand is used */ }
  await Promise.all([poLoad(), ensureJobsArchive()]);   // a PO line's job card may be an old one: no line is drawn without them
  if (!jobsArchive) { po.loaded = false; po.err = 'Could not load the older jobs.'; }
  if (drawn && drawn === po.sign && had === jobs && !po.err) return;   // nothing new came: the list on screen is right
  if (typeof mode === 'undefined' || mode === 'po-register') poRender();
}

// ── the tab ──
function poSetTab(k) { po.tab = k; try { localStorage.setItem('sa_po_tab', k); } catch (e) { /* private mode */ } poRender(); }
function poSetFilter(f) { po.filter = f; poRender(); }
function poSetType(v) { po.type = v; poRender(); }
function poSearch(v) { po.q = v; poRenderBody(); }
function poSetPeriod(v) {
  po.period = v;
  if (v !== 'custom') { const r = v === 'all' ? { from: '', to: '' } : periodToDateRange(v); po.dfrom = r.from; po.dto = r.to; }
  poRender();
}
function poSetDate(k, v) { po[k] = v; poRender(); }
// The Transfer/Dispatch Note ticks (the PM Register's, shared).
function poDcCan() { return typeof pmcOrderCanEdit === 'function' && pmcOrderCanEdit(); }
function poTick(id, on) { if (on) pmcState.sel.add(id); else pmcState.sel.delete(id); poRender(); }
function poTickAll(on) {
  for (const r of poVisibleRows()) for (const x of r.waiting) { if (on) pmcState.sel.add(x.j.id); else pmcState.sel.delete(x.j.id); }
  poRender();
}

function poRender() { poKeep(poDraw); }
function poDraw() {
  const el = document.getElementById('po-register-mode');
  if (!el) return;
  if (!po.loaded) {
    el.innerHTML = po.err
      ? `<div class="empty" style="padding:30px;">${esc(po.err)} <button class="btn btn-sm" onclick="enterPoRegister()">Retry</button></div>`
      : `<div class="empty" style="padding:30px;">Loading the PO Register…</div>`;
    return;
  }
  const rows = poLines(poRows());
  // A tick for the Transfer/Dispatch Note stays only on a job in Billing.
  if (typeof pmcState !== 'undefined') {
    const can = new Set(rows.flatMap(r => r.waiting.map(x => x.j.id)));
    for (const id of [...pmcState.sel]) if (!can.has(id)) pmcState.sel.delete(id);
  }
  // Company tabs: only companies with something here, A-Z by short name.
  const tabs = new Map();
  for (const r of rows) {
    if (!r.company) continue;
    const t = tabs.get(r.tab) || { key: r.tab, label: poShort(r.company), fulls: new Set(), n: 0, open: 0 };
    t.fulls.add(String(r.company).trim()); t.n++; if (r.status !== 'done') t.open++;
    tabs.set(r.tab, t);
  }
  if (po.tab !== 'all' && !tabs.has(po.tab)) po.tab = 'all';
  const tabList = [...tabs.values()].sort((a, b) => a.label.localeCompare(b.label));
  // The company tabs are white (owner, 2026-12-22), so they stand apart from the status filters under them.
  const tabBtn = (key, label, n, title) => `<button type="button" class="tab po-co-tab${po.tab === key ? ' active' : ''}" data-k="${esc(key)}" onclick="poSetTab(this.dataset.k)" title="${esc(title || '')}">${esc(label)} <span style="opacity:.7;font-size:11px;">${n}</span></button>`;
  const tabsHtml = tabBtn('all', 'All', rows.length, 'Every company')
    + tabList.map(t => tabBtn(t.key, t.label, t.n, [...t.fulls].join(' / '))).join('');
  const inTab = rows.filter(poInTab);
  const chips = PO_FILTERS.map(([k, l]) => {
    const n = inTab.filter(r => poMatches(r, k)).length;
    const st = PO_STATUS[k];
    const dot = st ? `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${st.chip};border:1px solid ${st.fg};margin-right:5px;"></span>`
      : k === 'late' ? `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#fecaca;border:1px solid #b91c1c;margin-right:5px;"></span>`
      : k === 'billing' ? `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#ede9fe;border:1px solid #6d28d9;margin-right:5px;"></span>` : '';
    return `<button type="button" class="tab${po.filter === k ? ' active' : ''}" onclick="poSetFilter('${k}')">${dot}${l} <span style="opacity:.7;font-size:11px;">${n}</span></button>`;
  }).join('');
  const cur = tabs.get(po.tab);
  const renameBtn = po.canEdit && cur
    ? `<button class="btn btn-sm" onclick="poRenameTab()" title="Change this tab's short name (${esc([...cur.fulls].join(' / '))})">Rename tab</button>` : '';
  const nSel = typeof pmcState !== 'undefined' ? pmcState.sel.size : 0;
  const dcBtn = poDcCan()
    ? `<button class="btn btn-sm bf-next" onclick="openDeliveryForm()" ${nSel ? '' : 'disabled'} title="One form for the Delivery Incharge with the jobs ticked (jobs in Billing, not delivered yet)" style="font-weight:700;">Transfer/Dispatch Note (${nSel})</button>` : '';
  const sel = 'padding:6px 8px;border:1px solid var(--border);border-radius:8px;font-family:var(--font);';
  el.innerHTML = `
    <style>#po-register-mode .po-co-tab:not(.active) { background: #fff; border-color: #d6d3d1; color: #1f2937; box-shadow: 0 1px 2px rgba(0,0,0,.06); }
      #po-register-mode .po-co-tab:not(.active):hover { border-color: ${PO_BRAND}; }
      #po-register-mode .tabs .tab { padding: 4px 11px; font-size: 13px; }
      #po-scroll { overflow: auto; width: 100%; box-sizing: border-box; background: #fff; border: 1px solid var(--border); border-radius: 10px; }
      /* Always the full width, whatever the company (owner, 2026-12-28: "each company table is different than other one"). */
      .po-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
      .po-table thead th { white-space: nowrap; }
      .po-table td.po-prod { min-width: 180px; }
      .po-table thead th { position: sticky; top: 0; z-index: 2; background: var(--bg2); }
      .po-table tfoot td { position: sticky; bottom: -1px; z-index: 2; background: #f8f1ea; box-shadow: 0 6px 0 #f8f1ea; border-top: 2px solid var(--border); }
      .po-table .po-r0 td { border-top: 2px solid var(--border); } .po-table .po-r1 td { border-top: 1px dashed var(--border); }
      .po-table .jr-missing, .po-table .jr-extra { white-space: normal !important; display: inline-block; max-width: 116px; }
      .po-acts { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; min-width: 100px; } .po-acts > span { display: inline-flex; gap: 4px; } .po-acts .btn { white-space: nowrap; }
      .po-jref { width: 112px; box-sizing: border-box; padding: 4px 6px; border: 1px solid #f59e0b; border-radius: 6px; font-family: var(--font); }
      @media (max-width: 1450px) { .po-table { font-size: 12px; } .po-table .btn-sm { font-size: 10.5px; padding: 3px 6px; } }</style>
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:4px 0 10px;">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <select id="po-type" onchange="poSetType(this.value)" title="Type of product - the same as in the Sale Report" style="${sel}">${JOBS_REPORT_TABS().map(t => `<option value="${t.key}"${po.type === t.key ? ' selected' : ''}>${t.key === 'all' ? 'All types' : esc(t.label)}</option>`).join('')}</select>
        <select onchange="poSetPeriod(this.value)" title="Period: a delivery's date, or the PO's date while it is not delivered" style="${sel}">${typeof reportPeriodOptions === 'function' ? reportPeriodOptions(po.period) : '<option value="all">All</option>'}</select>
        ${po.period === 'custom' ? `<input type="date" value="${esc(po.dfrom)}" onchange="poSetDate('dfrom', this.value)" style="${sel}"><input type="date" value="${esc(po.dto)}" onchange="poSetDate('dto', this.value)" style="${sel}">` : ''}
        <input type="search" id="po-q" value="${esc(po.q)}" oninput="poSearch(this.value)" placeholder="Search PO No., product, job no." style="padding:7px 10px;border:1px solid var(--border);border-radius:8px;min-width:240px;font-family:var(--font);">
        ${dcBtn}
        <button class="btn btn-sm" onclick="poPrint()" title="Print what is shown">Print</button>
        ${renameBtn}
        ${po.canEdit ? `<button class="btn btn-primary" onclick="poOpenEntry()">+ Add PO</button>` : ''}
      </div>
    </div>
    <div class="tabs" style="flex-wrap:wrap;gap:6px;margin:0 0 10px;">${tabsHtml}</div>
    <div class="tabs" style="flex-wrap:wrap;gap:6px;margin:0 0 12px;">${chips}</div>
    <div id="po-body"></div>`;
  poDrawBody(rows);
}

// What is shown: the tab, Period, filter and search; newest on top, each line at its own date (owner, 2026-12-22) - lines
// of one P.O. No. together where they have the same date.
function poVisibleGroups(rowsIn) {
  const rows = rowsIn || poLines(poRows());
  const q = poNorm(po.q);
  const list = rows.filter(r => poInTab(r) && poMatches(r, po.filter)
    && (!q || [r.po_no, r.product, r.company, poCodeOf(r), r.batch, ...r.jobs.map(j => 'e-' + j.id), ...(r.ship ? poShipJobs(r.ship).map(j => 'e-' + j.id) : [])].some(v => poNorm(v).includes(q))));
  const groups = new Map();
  for (const r of list) {
    // Batch rows of one PO and product (kin) are one block whatever their dates, at the newest of them.
    const k = r.kin ? 'kin:' + r.kin : r.day + (r.ship ? '|s|' : '|o|') + (r.po_no ? 'po:' + poNorm(r.company) + '|' + poNorm(r.po_no) : 'row:' + r.lineId);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  for (const g of groups.values()) if (g[0].kin) g.sort((a, b) => String(a.batch || '~').localeCompare(String(b.batch || '~'), undefined, { numeric: true }));
  return [...groups.values()].map(g => ({ g, day: g.map(r => r.day || '').sort().pop(), ship: g.every(r => r.ship) ? 1 : 0, at: Math.max(...g.map(poWhen)) }))
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0) || a.ship - b.ship || b.at - a.at).map(x => x.g);
}
function poVisibleRows(rowsIn) { return poVisibleGroups(rowsIn).flat(); }
function poTotals(list) {
  // The PO Qty once per PO line, however many deliveries of it are shown.
  const seen = new Set();
  return list.reduce((t, r) => {
    const own = r.from || [r.row || r], fresh = own.filter(x => !seen.has(x.id));
    own.forEach(x => seen.add(x.id));
    const q = !r.from ? (fresh.length ? poNum(r.qty) : 0) : r.qtyWhole ? (fresh.length === own.length ? poNum(r.qty) : 0) : fresh.reduce((a, x) => a + poNum(x.qty), 0);
    return { qty: t.qty + q, uc: t.uc + r.uc, del: t.del + (r.ship ? r.ship.cartons : 0), w: t.w + r.wastage, m: t.m + r.missing, ms: t.ms + r.missingSheets, x: t.x + (r.extra || 0), xs: t.xs + (r.extraSheets || 0) };
  }, { qty: 0, uc: 0, del: 0, w: 0, m: 0, ms: 0, x: 0, xs: 0 });
}

function poRenderBody(rowsIn) { poKeep(() => poDrawBody(rowsIn)); }
function poDrawBody(rowsIn) {
  const body = document.getElementById('po-body');
  if (!body) return;
  const sorted = poVisibleGroups(rowsIn);
  if (!sorted.length) {
    body.innerHTML = `<div class="empty" style="padding:30px;">${po.entries.length || (rowsIn || []).length ? 'Nothing here.' : 'No PO lines yet - "+ Add PO" writes the first.'}</div>`;
    return;
  }
  const flat = sorted.flat();
  const showCo = po.tab === 'all';
  const tickCol = poDcCan() && flat.some(r => r.waiting.length);
  const waitingShown = flat.flatMap(r => r.waiting.map(x => x.j.id));
  const th = (s, right, title, cls) => `<th${cls ? ` class="${cls}"` : ''} style="text-align:${right ? 'right' : 'left'};padding:8px 7px;font-size:11px;text-transform:uppercase;letter-spacing:.02em;color:var(--text2);border-bottom:2px solid var(--border);"${title ? ` title="${esc(title)}"` : ''}>${s}</th>`;
  const tickAll = tickCol ? `<th style="padding:8px 6px;border-bottom:2px solid var(--border);width:28px;"><input type="checkbox" title="Tick every job in Billing (shown here)" ${waitingShown.length && waitingShown.every(id => pmcState.sel.has(id)) ? 'checked' : ''} onchange="poTickAll(this.checked)" style="width:16px;height:16px;cursor:pointer;"></th>` : '';
  const tot = poTotals(flat);
  const nCols = (tickCol ? 1 : 0) + (showCo ? 1 : 0) + 10 + (po.canEdit ? 1 : 0);   // PO, Product, Item Code, Qty, Due, Job, UC, Delivered, Wastage, Status
  // Each column as wide as its text (owner, 2026-12-27: too much white space), the table always full width (2026-12-28).
  let html = `<div id="po-scroll">
    <table class="po-table${showCo ? '' : ' po-one-co'}">
      <thead><tr>${tickAll}${th('P.O. No.', 0, 'With the PO date')}${showCo ? th('Company') : ''}${th('Product', 0, '', 'po-prod-h')}${th('Item Code', 0, "The product's Item Code - the PO line's, else the Code on its job card")}${th('PO Qty', 1)}${th('Due Date', 0, "The Deadline (the date we planned) and the client's due date")}${th('Job Card')}${th('Printed UC', 1)}${th('Delivered', 1)}${th('Wastage', 1, 'What the operators recorded; under it the Missing (printed UC less delivered less recorded wastage) or the Extra')}${th('Status', 0, 'The stage the job is in, and the date it was delivered: green on time, red late')}${po.canEdit ? th('') : ''}</tr></thead><tbody>`;
  for (const g of sorted) g.forEach((r, i) => { html += poRowHtml(r, i, new Set(g.map(x => poNorm(x.product))).size, showCo, tickCol); });
  const tdT = 'padding:8px 7px;text-align:right;white-space:nowrap;';
  const lead = (tickCol ? 1 : 0) + (showCo ? 1 : 0) + 3;
  html += `</tbody><tfoot><tr style="font-weight:700;background:var(--bg2);border-top:2px solid var(--border);">
      <td colspan="${lead}" style="padding:8px 10px;">${flat.length} line${flat.length === 1 ? '' : 's'}</td>
      <td style="${tdT}">${tot.qty ? poFmt(tot.qty) : ''}</td><td></td><td></td>
      <td style="${tdT}">${tot.uc ? poFmt(tot.uc) : ''}</td><td style="${tdT}">${tot.del ? poFmt(tot.del) : ''}</td>
      <td style="${tdT}">${tot.w ? poFmt(tot.w) + ' UC' : ''}${tot.m ? `<div style="margin-top:3px;"><span class="jr-missing">Missing ${poFmt(tot.m)} UC${typeof mqSheetsTxt === 'function' ? mqSheetsTxt(tot.ms) : ''}</span></div>` : ''}${tot.x ? `<div style="margin-top:3px;"><span class="jr-extra">Extra ${poFmt(tot.x)} UC${typeof mqSheetsTxt === 'function' ? mqSheetsTxt(tot.xs) : ''}</span></div>` : ''}</td>
      <td colspan="${nCols - lead - 6}"></td></tr></tfoot></table></div>`;
  body.innerHTML = html;
}

// The stage the job is in (owner, 2026-12-22: the Status column says where the job is).
function poStageText(j) {
  if (!j) return '';
  if (isDone(j)) return 'Delivered';
  const st = String(j.issuance_status || '');
  if (st === 'new') return j.design && j.design.status === 'in' ? 'In Design' : 'New job';
  if (st === 'pending') return 'Pending Stock';
  const si = Math.max(0, Math.min(STAGES.length - 1, parseInt(j.stage_index, 10) || 0));
  return STAGES[si] + (typeof isBlocked === 'function' && isBlocked(j) ? ' (blocked)' : '');
}
// The client's due date of a row: the PO line's delivery date; a job card with no PO line has its own, if any.
function poDueOf(r) { return r.kind === 'entry' ? (r.e.delivery_date || '') : (r.j.po_due_date || ''); }
// The job card's own date (its Date field, else the day it was made).
function poMadeOf(j) { return (j && (j.dateissued || poDayOf(j.created_at))) || ''; }
// The PO's own date: the PO line's; a job card with no PO line has none unless one was matched to it.
function poPoDateOf(r) { return r.kind === 'entry' ? poDateOf(r.e) : (r.j.po_date || ''); }
// The Deadline (the date we planned) of the line's own job cards - not of an older job card a repeat PO went from.
function poDeadlinesOf(r) { return [...new Set(r.jobs.map(j => poIsoDay(j.deadline)).filter(Boolean))].sort(); }
// Due Date column: the Deadline, and below it the client's due date; only "late" is red (owner, 2026-12-27).
function poDatesHtml(r, print) {
  const line = (label, day, style) => `<div style="white-space:nowrap;${style}"><span style="font-size:${print ? '7pt' : '10.5px'};">${label}</span> ${fmtDMY(day)}</div>`;
  const due = poDueOf(r);
  return poDeadlinesOf(r).map(d => line('Deadline', d, '')).join('') + (due ? line('Due', due, '') : '');
}
// The delivery's date, in the Status column (owner, 2026-12-22): red with "late" after the due date (the Deadline when
// there is no due date), else green.
function poShipDatesHtml(r, print) {
  const due = poDueOf(r) || r.date;
  // Two job cards on one invoice that went on two days: each day.
  const parts = r.ship ? (r.ship.parts || [r.ship]) : [];
  const days = [...new Set(parts.filter(s => isFinite(s.ms) && s.ms).map(s => poDayOf(s.ms)))];
  return days.map(day => {
    const late = !!due && day > due;
    const color = !due ? (print ? '#000' : 'var(--text2)') : late ? '#b91c1c' : '#15803d';
    const tip = !due ? 'Delivered on this day' : `Delivered ${late ? 'after' : 'by'} the ${poDueOf(r) ? 'due date' : 'deadline'} (${fmtDMY(due)})`;
    return `<div style="font-size:${print ? '7pt' : '11px'};font-weight:700;color:${color};white-space:nowrap;margin-top:2px;" title="${tip}">${fmtDMY(day)}${late ? ' late' : ''}</div>`;
  }).join('');
}
// Which delivery of its job card a line is: "1st · partial", "2nd · final", '' for a job delivered in one go. A line with
// several deliveries says it for each, with its quantity: "E-155 2nd 4,000 · final". Every one is listed, so they add up to the
// total (owner, 2026-12-26: a job delivered in one go was left out).
function poShipTags(ship) {
  const many = poShipJobs(ship).length > 1;
  // A MIL delivery is partial while its PO is short, whatever its job card still holds.
  const list = (ship.parts || [ship]).map(s => isMilJobRow(s.j) ? { ...s, mil: true, final: !milShortPo(s.j, (s.d && s.d.po_no) || s.j.ref) } : s);
  return list.filter(s => ship.parts || !(s.final && s.count === 1))
    .map(s => ({ partial: !s.final, txt: (many ? 'E-' + s.j.id : '') + (s.final && s.count === 1 ? '' : ' ' + ordinalOf(s.no)) + (ship.parts ? ' ' + poFmt(s.cartons) : '') + (!s.final ? ' · partial' : s.mil ? '' : ' · final') })).map(t => ({ ...t, txt: t.txt.trim() }));
}
// The same under the quantity: partial yellow, final green. The line for what is still to go says how much went before.
function poShipsHtml(r) {
  const tag = (partial, txt) => `<div style="font-size:10.5px;font-weight:700;margin-top:2px;white-space:nowrap;"><span style="display:inline-block;padding:0 6px;border-radius:999px;background:${partial ? '#fef3c7' : '#dcfce7'};color:${partial ? '#92400e' : '#166534'};">${txt}</span></div>`;
  if (!r.ship) return r.ships.length ? tag(true, `${poFmt(r.delivered)} delivered before`) : '';
  return poShipTags(r.ship).map(t => tag(t.partial, t.txt)).join('');
}
// The job cards of a line: a delivery's own (an older one, when the PO line had none), else the line's. The line for
// what is still to go on a PO line with no job card of its own names the job card(s) its deliveries came from (owner,
// 2026-12-23: "why is there no job number of this partial delivery").
function poLineJobs(r) {
  // One line per PO: the job cards it was delivered from, then those still to go (owner, 2026-12-26).
  if (r.ship) return [...new Set([...poShipJobs(r.ship), ...(r.togo ? [...r.waiting.map(x => x.j), ...r.jobs] : [])])];
  if (r.jobs.length) return r.jobs;
  if (r.waiting.length) return r.waiting.map(x => x.j);
  return [...new Set(r.ships.flatMap(poShipJobs))];
}
// Status: Billing while a job waits for its delivery to be recorded, else the stage the job card is in.
function poStatusText(r) {
  if (r.waiting.length) return 'Billing';
  const left = r.togo && r.status !== 'done' ? r.jobs.filter(j => !isDone(j)) : [];
  if (r.ship) return r.status === 'done' ? 'Delivered' : left.length ? [...new Set(left.map(poStageText))].join(' / ') : 'Partly delivered';
  return r.jobs.length ? [...new Set((left.length ? left : r.jobs).map(poStageText))].join(' / ') : r.status === 'partial' ? 'Partly delivered' : PO_STATUS[r.status].label;
}

function poRowHtml(r, i, n, showCo, tickCol) {
  const st = PO_STATUS[r.status];
  const td = (s, extra, cls) => `<td${cls ? ` class="${cls}"` : ''} style="padding:5px 8px;vertical-align:top;${extra || ''}">${s}</td>`;
  let poCell;
  if (r.po_no) poCell = i === 0 ? `<b>${esc(r.po_no)}</b>${n > 1 ? `<div style="font-size:11px;color:var(--text2);">${n} products</div>` : ''}` : `<b>${esc(r.po_no)}</b>`;
  else if (r.kind === 'job' && po.canEdit && r.first) poCell = `<input id="po-jref-${r.j.id}" class="po-jref" placeholder="Write P.O. No." title="Saves by itself when you press Enter or leave the box" onblur="if(document.activeElement!==this)poSaveJobPo(${r.j.id}, this.value)" onkeydown="if(event.key==='Enter')this.blur()">`;
  else poCell = `<span style="color:#b45309;font-weight:600;">No PO number</span>`;
  // The job card with the day it was made, and the Transfer/Dispatch Note it is on.
  const lineJobs = poLineJobs(r);
  const jobsCell = lineJobs.length
    ? lineJobs.map(j => {
        const x = r.waiting.find(p => p.j.id === j.id);
        const older = r.kind === 'entry' && !r.jobs.includes(j) && poNorm(j.ref) !== poNorm(r.po_no);
        const part = r.ship && r.ship.parts && lineJobs.length > 1 ? r.ship.parts.filter(p => p.j === j).reduce((a, p) => a + p.cartons, 0) : 0;
        return `<span onclick="openEdit(${j.id})" title="Open the job card" style="cursor:pointer;font-weight:700;text-decoration:underline;white-space:nowrap;">E-${j.id}</span>`
          + (part ? ` <span style="font-size:11px;" title="Delivered from this job card${poMadeOf(j) ? ', made ' + fmtDMY(poMadeOf(j)) : ''}">${poFmt(part)}</span><br>` : '')
          + (poMadeOf(j) && !part ? `<div style="font-size:11px;color:var(--text2);white-space:nowrap;" title="The job card's date">${fmtDMY(poMadeOf(j))}</div>` : '')
          + (older ? `<div style="font-size:10.5px;color:var(--text2);white-space:nowrap;" title="Delivered on this PO from an older job card">older job card</div>` : '')
          + (x && typeof pmcOrderCellHtml === 'function' ? pmcOrderCellHtml(x) : '');
      }).join('')
    : `<span style="color:var(--text3);">—</span>`;
  const qty = poNum(r.qty);
  // Delivered: this delivery's quantity only - the PO Qty has its own column (owner, 2026-12-23). The line for what is
  // still to go says how much went before.
  const delivered = r.ship ? `${poFmt(r.ship.cartons)}${poShipsHtml(r)}` : r.ships.length ? poShipsHtml(r) : '<span style="color:var(--text3);">—</span>';
  const date = (poDatesHtml(r) || '<span style="color:var(--text3);">—</span>')
    + (r.late ? `<div style="font-size:11px;color:#dc2626;font-weight:700;white-space:nowrap;" title="Past the ${poDueOf(r) ? 'due date' : 'deadline'} and not delivered">${poDaysLate(r.date)} late</div>` : '');
  const billing = r.waiting.length > 0;
  const status = `<span style="display:inline-block;background:${billing ? '#ede9fe' : st.chip};color:${billing ? '#6d28d9' : st.fg};font-weight:700;font-size:11px;padding:2px 8px;border-radius:999px;white-space:nowrap;" title="${esc(billing ? 'Billed - waiting for its delivery to be recorded' : st.label)}">${esc(poStatusText(r))}</span>`
    + (r.status === 'partial' && poStatusText(r) !== 'Partly delivered' ? `<div style="font-size:10.5px;color:#a16207;font-weight:700;margin-top:2px;">Partly delivered</div>` : '')
    + poShipDatesHtml(r);
  let actions = '';
  if (po.canEdit) {
    actions = r.kind === 'entry'
      ? `<div class="po-acts">
          ${r.jobs.length || r.ships.length || r.waiting.length ? '' : `<button class="btn btn-sm btn-primary" style="white-space:nowrap;" onclick="poMakeJob(${r.e.id})" title="A new job card filled from this product's last job card, with this PO">Make Job Card</button>`}
          ${(r.entries && r.entries.length ? r.entries : [r.e]).map((e, k, l) => `<span><button class="btn btn-sm" onclick="poOpenEntry(${e.id})" title="Edit this PO line${l.length > 1 ? ` (${poFmt(poNum(e.po_qty))})` : ''}">Edit</button>
          <button class="btn btn-sm" onclick="poDeleteEntry(${e.id})" title="Remove this PO line${l.length > 1 ? ` (${poFmt(poNum(e.po_qty))})` : ''}">Delete</button></span>`).join('')}
        </div>` : '';
  }
  const tick = tickCol ? td(r.waiting.map(x => `<input type="checkbox" ${pmcState.sel.has(x.j.id) ? 'checked' : ''} onchange="poTick(${x.j.id}, this.checked)" title="E-${x.j.id} in the Transfer/Dispatch Note" style="width:16px;height:16px;cursor:pointer;">`).join('<br>'), 'padding:8px 6px;') : '';
  const right = 'text-align:right;';
  // Wastage (what the operators recorded) and, under it, the Unrecorded - both in UC (owner, 2026-12-22: printed UC
  // less delivered = all the waste; the operators' share is Wastage, the rest is Unrecorded, also in sheets).
  const wasteCell = (r.wastage ? `${poFmt(r.wastage)} <span style="font-size:10.5px;color:var(--text2);">UC</span>` : '')
    + (r.missing ? `<div style="margin-top:3px;"><span class="jr-missing" style="cursor:pointer;white-space:nowrap;" onclick="openMissingQty(${r.pm.find(x => x.missing).j.id})" title="Missing: printed UC less delivered, less the wastage the operators wrote. Click for the working.">Missing ${poFmt(r.missing)} UC${typeof mqSheetsTxt === 'function' ? mqSheetsTxt(r.missingSheets) : ''}</span></div>` : '')
    + (r.extra ? `<div style="margin-top:3px;"><span class="jr-extra" style="cursor:pointer;white-space:nowrap;" onclick="openMissingQty(${r.extraJob})" title="Extra: more Ready / delivered than the issued sheets, recorded wastage and ups say - some wastage may be written too high. Click for the working.">Extra ${poFmt(r.extra)} UC${typeof mqSheetsTxt === 'function' ? mqSheetsTxt(r.extraSheets) : ''}</span></div>` : '');
  const qtyCell = qty ? poFmt(qty) : esc(r.qty || '—');
  // The PO date under the P.O. No.; plain, no colour (owner, 2026-12-27).
  if (poPoDateOf(r)) poCell += `<div style="font-size:11px;color:var(--text2);white-space:nowrap;" title="PO date">${fmtDMY(poPoDateOf(r))}</div>`;
  const notes = r.kind === 'entry' && r.e.notes ? `<div style="font-size:11px;color:var(--text2);">${esc(r.e.notes)}</div>` : '';
  return `<tr class="${i === 0 ? 'po-r0' : 'po-r1'}">
    ${tick}${td(poCell)}${showCo ? td(`<span title="${esc(r.company)}">${esc(poShort(r.company))}</span>`) : ''}
    ${td(`<b>${esc(r.product || '')}</b>${r.batch ? ` <span class="po-batch" style="font-size:11.5px;color:var(--text2);white-space:nowrap;" title="Batch No.">· Batch ${esc(r.batch)}</span>` : ''}${notes}`, '', 'po-prod')}${td(poCodeOf(r) ? esc(poCodeOf(r)) : '<span style="color:var(--text3);">—</span>', 'white-space:nowrap;')}${td(qtyCell, right)}
    ${td(date)}${td(jobsCell)}${td(r.uc ? poFmt(r.uc) : '', right)}${td(delivered, right)}${td(wasteCell, right)}
    ${td(status)}${po.canEdit ? td(actions, 'text-align:right;') : ''}
  </tr>`;
}
function poDaysLate(date) {
  const d = Math.round((Date.parse(poToday() + 'T00:00:00Z') - Date.parse(date + 'T00:00:00Z')) / 864e5);
  return d === 1 ? '1 day' : d + ' days';
}

// ── print: what is shown, as on screen ──
function poPrint() {
  const list = poVisibleRows();
  if (!list.length) { notify('Nothing to print - empty filter result.'); return; }
  const td = 'border:1px solid #000;padding:3px 5px;vertical-align:top;';
  const tdR = td + 'text-align:right;white-space:nowrap;';
  const tot = poTotals(list);
  const f = n => n ? poFmt(n) : '';
  const filter = (PO_FILTERS.find(x => x[0] === po.filter) || [, 'All'])[1];
  const tabName = po.tab === 'all' ? 'All companies' : (list[0] ? poShort(list[0].company) : po.tab);
  const scope = `${tabName}${po.type === 'all' ? '' : ' · ' + (JOBS_REPORT_TABS().find(t => t.key === po.type) || {}).label} · ${filter}${po.dfrom || po.dto ? ' · ' + (po.dfrom ? fmtDMY(po.dfrom) : '…') + ' to ' + (po.dto ? fmtDMY(po.dto) : '…') : ''}${po.q.trim() ? ' · Search: ' + po.q.trim() : ''}`;
  const html = `<div style="${REPORT_PRINT_WRAP}">
    <div style="margin-bottom:6px;">${reportPrintHeading({ title: 'PO REGISTER', scope, dateText: `Printed: ${fmtDMYT12(new Date())}` })}</div>
    <table style="width:100%;font-size:8pt;border-collapse:collapse;">
      <tr style="background:#f3eee4;"><th style="${td}">P.O. No.</th><th style="${td}">Company</th><th style="${td}">Product</th><th style="${td}">Item Code</th><th style="${td}">PO Qty</th><th style="${td}">Due Date</th><th style="${td}">Job Card</th><th style="${td}">Printed UC</th><th style="${td}">Delivered</th><th style="${td}">Wastage (UC)</th><th style="${td}">Status</th></tr>
      ${list.map(r => `<tr>
        <td style="${td}white-space:nowrap;"><b>${esc(r.po_no || '')}</b>${poPoDateOf(r) ? `<div style="font-size:7pt;">PO ${fmtDMY(poPoDateOf(r))}</div>` : ''}</td><td style="${td}">${esc(poShort(r.company || ''))}</td><td style="${td}">${esc(r.product || '')}${r.batch ? ` · Batch ${esc(r.batch)}` : ''}</td><td style="${td}white-space:nowrap;">${esc(poCodeOf(r) || '')}</td>
        <td style="${tdR}">${poNum(r.qty) ? poFmt(poNum(r.qty)) : esc(r.qty || '')}</td>
        <td style="${td}white-space:nowrap;">${poDatesHtml(r, true)}${r.late ? 'late' : ''}</td>
        <td style="${td}white-space:nowrap;">${poLineJobs(r).map(j => 'E-' + j.id + (poMadeOf(j) ? `<div style="font-size:7pt;">${fmtDMY(poMadeOf(j))}</div>` : '')).join('')}</td>
        <td style="${tdR}">${f(r.uc)}</td>
        <td style="${tdR}">${f(r.ship ? r.ship.cartons : 0)}${r.ship ? poShipTags(r.ship).map(t => `<div style="font-size:7pt;">${t.txt}</div>`).join('') : r.ships.length ? `<div style="font-size:7pt;">${poFmt(r.delivered)} before</div>` : ''}</td>
        <td style="${tdR}">${f(r.wastage)}${r.missing ? `<div style="font-size:7pt;">Missing ${poFmt(r.missing)}${typeof mqSheetsTxt === 'function' ? mqSheetsTxt(r.missingSheets) : ''}</div>` : ''}${r.extra ? `<div style="font-size:7pt;">Extra ${poFmt(r.extra)}${typeof mqSheetsTxt === 'function' ? mqSheetsTxt(r.extraSheets) : ''}</div>` : ''}</td>
        <td style="${td}white-space:nowrap;">${esc(poStatusText(r))}${r.status === 'partial' && poStatusText(r) !== 'Partly delivered' ? '<br>Partly delivered' : ''}${poShipDatesHtml(r, true)}</td></tr>`).join('')}
      <tr style="font-weight:bold;background:#f3eee4;"><td style="${td}" colspan="4">${list.length} line${list.length === 1 ? '' : 's'}</td><td style="${tdR}">${f(tot.qty)}</td><td style="${td}"></td><td style="${td}"></td><td style="${tdR}">${f(tot.uc)}</td><td style="${tdR}">${f(tot.del)}</td><td style="${tdR}">${f(tot.w)}${tot.m ? `<div style="font-size:7pt;">Missing ${f(tot.m)}</div>` : ''}${tot.x ? `<div style="font-size:7pt;">Extra ${f(tot.x)}</div>` : ''}</td><td style="${td}"></td></tr>
    </table></div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>${html}`;
  reportPrintPrepare(area, 'landscape');
  setTimeout(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); }, 200);
}

// ── add / edit a PO line ──
function poKnownPairs() {
  const pairs = new Map();
  const add = (c, p) => { if (!c || !p) return; const k = poNorm(c) + '|' + poNorm(p); if (!pairs.has(k)) pairs.set(k, { company: String(c).trim(), product: String(p).trim() }); };
  for (const j of poJobsAll().slice().sort((a, b) => b.id - a.id)) add(j.client, j.name);
  for (const e of po.entries) add(e.company, e.product);
  return [...pairs.values()];
}
function poProductOptions() {
  const c = poNorm((document.getElementById('po-f-company') || {}).value);
  const list = poKnownPairs().filter(p => !c || poNorm(p.company) === c).map(p => p.product);
  const dl = document.getElementById('po-dl-product');
  if (dl) dl.innerHTML = [...new Set(list)].sort((a, b) => a.localeCompare(b)).map(p => `<option value="${esc(p)}"></option>`).join('');
  const dc = document.getElementById('po-dl-code');
  if (dc) dc.innerHTML = poCodePairs().filter(p => !c || poNorm(p.company) === c).map(p => `<option value="${esc(p.code)}">${esc(p.product)}</option>`).join('');
}
// Item Code (owner, 2026-12-28): the Code on the product's job cards, latest first - one per company + product.
function poCodePairs() {
  const out = new Map();
  for (const j of poJobsAll().slice().sort((a, b) => b.id - a.id)) {
    const code = String(j.jobcode || '').trim();
    if (!code || !j.client || !j.name) continue;
    const k = poNorm(j.client) + '|' + poNorm(j.name);
    if (!out.has(k)) out.set(k, { company: String(j.client).trim(), product: String(j.name).trim(), code });
  }
  return [...out.values()];
}
function poCodeOf(r) {
  const own = r.kind === 'entry' && r.e && r.e.item_code;
  if (own) return own;
  const j = (r.jobs || []).find(x => x && String(x.jobcode || '').trim());
  if (j) return String(j.jobcode).trim();
  const p = poCodePairs().find(x => poNorm(x.company) === poNorm(r.company) && poNorm(x.product) === poNorm(r.product));
  return p ? p.code : '';
}
// Picking the product fills its code (unless one was typed for another product).
function poCodeFromProduct() {
  const c = poNorm((document.getElementById('po-f-company') || {}).value), pr = poNorm((document.getElementById('po-f-product') || {}).value);
  const el = document.getElementById('po-f-code');
  if (!el || !pr) return;
  const p = poCodePairs().find(x => poNorm(x.product) === pr && (!c || poNorm(x.company) === c));
  if (p && (!el.value.trim() || el.dataset.auto === '1')) { el.value = p.code; el.dataset.auto = '1'; }
  else if (!p && el.dataset.auto === '1') { el.value = ''; }
}
// Typing a code picks its product (and the company, if none yet).
function poProductFromCode() {
  const el = document.getElementById('po-f-code');
  if (!el) return;
  el.dataset.auto = '';
  const code = poNorm(el.value);
  if (!code) return;
  const co = document.getElementById('po-f-company'), pr = document.getElementById('po-f-product');
  const c = poNorm(co && co.value);
  const hits = poCodePairs().filter(x => poNorm(x.code) === code);
  const p = hits.find(x => !c || poNorm(x.company) === c) || (!c ? hits[0] : null);
  if (!p) return;
  el.value = p.code;   // written as the product has it
  if (co && !co.value.trim()) { co.value = p.company; poProductOptions(); }
  if (pr && poNorm(pr.value) !== poNorm(p.product)) { pr.value = p.product; newProductCheck('po-f-product', 'po-f-product-new', true); }
}
function poOpenEntry(id, keep) {
  const e = id ? po.entries.find(x => x.id === id) : (keep || {});
  if (id && !e) { notify('That PO line is gone - refresh.'); return; }
  const companies = [...new Set(poKnownPairs().map(p => p.company))].sort((a, b) => a.localeCompare(b));
  const curTab = !id && !keep && po.tab !== 'all' ? poKnownPairs().find(p => poTabKey(p.company) === po.tab) : null;
  const v = k => esc(e[k] == null ? '' : e[k]);
  // A line with no Batch No. of its own shows its job card's (owner, 2026-12-30: "why havent it picked batch number
  // from the job card") - Save writes it onto the line.
  let batch = String(e.batch_no || '').trim();
  if (id && !batch) {
    const row = poRows().find(r => r.kind === 'entry' && r.e.id === id);
    const j = row && row.jobs.find(x => x && String(x.bno || '').trim());
    if (j) batch = String(j.bno).trim();
  }
  const lbl = s => `<div style="font-size:12px;font-weight:700;color:var(--text2);margin:10px 0 4px;">${s}</div>`;
  const inp = 'width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-family:var(--font);font-size:14px;box-sizing:border-box;';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:520px;">
    <h2>${id ? 'Edit PO line' : 'Add PO'}</h2>
    ${lbl('Company *')}<input id="po-f-company" list="po-dl-company" style="${inp}" value="${id || keep ? v('company') : (curTab ? esc(curTab.company) : '')}" oninput="poProductOptions()" placeholder="Pick or type the company">
    <datalist id="po-dl-company">${companies.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>
    ${lbl('Product (job name) *')}<input id="po-f-product" list="po-dl-product" style="${inp}" value="${v('product')}" placeholder="Pick the product - or type a new one" oninput="newProductCheck('po-f-product', 'po-f-product-new')" onchange="newProductCheck('po-f-product', 'po-f-product-new', true); poCodeFromProduct()">
    <div id="po-f-product-new"></div>
    <datalist id="po-dl-product"></datalist>
    <datalist id="po-dl-code"></datalist>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;">
      <div>${lbl('Item Code')}<input id="po-f-code" list="po-dl-code" style="${inp}" value="${v('item_code')}" placeholder="From the product" onchange="poProductFromCode()" title="The product's Item Code (the Code on its job card) - picking the product fills it; typing a code picks its product"></div>
      <div>${lbl('P.O. No.')}<input id="po-f-po" style="${inp}" value="${v('po_no')}"></div>
      <div>${lbl('PO Qty')}<input id="po-f-qty" style="${inp}" value="${v('po_qty')}" inputmode="numeric"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;">
      <div>${lbl('Batch No.')}<input id="po-f-batch" style="${inp}" value="${esc(batch)}" placeholder="e.g. B-11" title="The batch this PO line is for - it goes onto the job card made from it. Another batch of the same product is its own line"></div>
      <div>${lbl('PO Date')}<input id="po-f-podate" type="date" style="${inp}" value="${esc(e.po_date || (id ? poDayOf(e.created_at) : poToday()))}" title="The PO's own date - today, or the day it came"></div>
      <div>${lbl('Delivery Date (due)')}<input id="po-f-date" type="date" style="${inp}" value="${v('delivery_date')}" title="The client's delivery date - the Due date on the job card"></div>
    </div>
    ${lbl('Notes')}<input id="po-f-notes" style="${inp}" value="${v('notes')}" placeholder="Optional">
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      ${id ? '' : `<button class="btn" onclick="poSaveEntry(0, true)" title="Save, then add another product on the same P.O. No.">Save &amp; add another product</button>`}
      <button class="btn btn-primary" onclick="poSaveEntry(${id || 0})">Save</button>
    </div>
  </div>`);
  poProductOptions();
  newProductCheck('po-f-product', 'po-f-product-new', true);
  setTimeout(() => { const f = document.getElementById(id || keep ? 'po-f-product' : 'po-f-company'); if (f) f.focus(); }, 50);
}
async function poSaveEntry(id, another) {
  const g = k => (document.getElementById(k) || {}).value || '';
  const body = { company: g('po-f-company').trim(), product: g('po-f-product').trim(), po_no: g('po-f-po').trim(),
    po_qty: g('po-f-qty').trim(), delivery_date: g('po-f-date'), notes: g('po-f-notes').trim(), po_date: g('po-f-podate'), item_code: g('po-f-code').trim(),
    batch_no: g('po-f-batch').trim() };
  if (!body.company || !body.product) { notify('Pick the company and the product.'); return; }
  showSaving(true);
  try {
    if (id) {
      const r = await api('PUT', `/api/po-register/${id}`, body);
      // A new P.O. No. went onto this line's job cards too.
      for (const j of (r && r.jobs) || []) jobs = jobs.map(x => Number(x.id) === Number(j.id) ? { ...x, ref: j.ref } : x);
      for (const j of (r && r.batched) || []) jobs = jobs.map(x => Number(x.id) === Number(j.id) ? { ...x, bno: j.bno } : x);   // and a new Batch No.
    } else await api('POST', '/api/po-register', body);
    await poLoad();
    closeModal(); poRender();
    notify(id ? 'PO line saved' : 'PO line added');
    if (another) poOpenEntry(0, { company: body.company, po_no: body.po_no, delivery_date: body.delivery_date, po_date: body.po_date });
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function poDeleteEntry(id) {
  const e = po.entries.find(x => x.id === id);
  if (!e) return;
  if (!(await confirmDialog({ title: 'Remove this PO line?', message: `${e.product} - PO ${e.po_no || '(no number)'}. Its job cards stay as they are. The Activity Log keeps a record.`, danger: true, confirmText: 'Remove' }))) return;
  showSaving(true);
  try { await api('DELETE', `/api/po-register/${id}`); await poLoad(); poRender(); notify('PO line removed'); }
  catch (err) { notify('Error: ' + err.message); }
  showSaving(false);
}

// ── make the job card ──
function poSetVal(id, val) {
  const el = document.getElementById(id);
  if (!el || val == null) return;
  el.value = val;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
async function poMakeJob(entryId) {
  if (!(await ensureJobsArchive()) && !jobsArchive) { notify('Could not load the older jobs - check the connection and try again.'); return; }
  const line = poRows().find(r => r.kind === 'entry' && r.e.id === entryId);
  if (line && line.jobs.length) { notify('This PO line has a job card already'); poRender(); return; }
  const e = po.entries.find(x => x.id === entryId);
  if (!e) { notify('That PO line is gone - refresh.'); return; }
  // Like Duplicate: the product's latest job card of this company.
  const src = poJobsAll().filter(j => poNorm(j.client) === poNorm(e.company) && poNorm(j.name) === poNorm(e.product))
    .sort((a, b) => b.id - a.id)[0];
  if (src) openDuplicateJob(src.id);
  else { openAdd(); poSetVal('f-name', e.product); poSetVal('f-client', e.company); }
  poSetVal('f-ref', e.po_no);
  poSetVal('f-qty', e.po_qty);
  poSetVal('f-deadline', e.delivery_date || '');
  if (e.item_code) poSetVal('f-jobcode', e.item_code);   // the PO line's Item Code goes onto the new job card
  if (e.batch_no) poSetVal('f-bno', e.batch_no);         // and its Batch No.
  window._poPendingEntryId = e.id;   // saveAdd gives the new job card to this line
  if (!src) notify('New product - no earlier job card to copy from. Fill in the rest.');
}
// Called by saveAdd once the job card is made.
async function poLinkNewJob(entryId, jobId) {
  try {
    const e = await api('POST', `/api/po-register/${entryId}/link`, { job_id: jobId });
    const i = po.entries.findIndex(x => x.id === e.id);
    if (i >= 0) po.entries[i] = e; else po.entries.push(e);
    if (typeof mode !== 'undefined' && mode === 'po-register') poRender();
  } catch (err) { notify('PO Register: ' + err.message); }
}

// ── a job card with no P.O. No. ──
// Saved by itself (owner, 2026-12-22 - no Save button): on Enter, or when the box is left. Not while typing, so a half
// number never goes onto the job card.
const poJrefSaving = new Set();
async function poSaveJobPo(jobId, value) {
  const v = String(value || '').trim();
  if (!v || po.redrawing || poJrefSaving.has(jobId)) return;
  poJrefSaving.add(jobId);
  const el = document.getElementById('po-jref-' + jobId);
  if (el) el.disabled = true;
  try {
    const r = await api('POST', `/api/po-register/job/${jobId}/po-no`, { po_no: v });
    jobs = jobs.map(x => Number(x.id) === Number(jobId) ? { ...x, ref: r.ref, ...(r.jobcode ? { jobcode: r.jobcode } : {}) } : x);
    poJrefSaving.delete(jobId);
    if (r.linked) await poLoad();   // its open PO line with this P.O. No. took it (owner, 2026-12-29)
    if (typeof mode === 'undefined' || mode === 'po-register') poRender();
    notify(r.linked ? `P.O. No. ${v} saved on E-${jobId} - it is that PO's job card now` : `P.O. No. ${v} saved on E-${jobId}`);
  } catch (e) {
    poJrefSaving.delete(jobId);
    const box = document.getElementById('po-jref-' + jobId);
    if (box) { box.disabled = false; box.style.borderColor = '#dc2626'; }
    notify('P.O. No. not saved: ' + e.message);
  }
}
// A redraw keeps what is being typed in the P.O. No. boxes, the cursor, and where the list was scrolled to.
function poKeep(draw) {
  const typed = [...document.querySelectorAll('#po-body .po-jref')].filter(x => x.value).map(x => [x.id, x.value]);
  const a = document.activeElement;
  const foc = a && (a.id === 'po-q' || (a.classList && a.classList.contains('po-jref'))) ? { id: a.id, at: a.selectionStart } : null;
  const box = document.getElementById('po-scroll');
  const top = box ? box.scrollTop : 0;
  po.redrawing = true;
  try { draw(); } finally { po.redrawing = false; }
  for (const [id, v] of typed) { const x = document.getElementById(id); if (x) x.value = v; }
  const box2 = document.getElementById('po-scroll');
  if (box2 && top) box2.scrollTop = top;
  if (foc) { const x = document.getElementById(foc.id); if (x && x !== document.activeElement) { x.focus({ preventScroll: true }); try { x.setSelectionRange(foc.at, foc.at); } catch (e) { /* a box without a cursor */ } } }
  poFit();
}
// The list fits the screen (owner, 2026-12-22): it scrolls inside its own box, its headings and totals staying in view.
function poFit() {
  const box = document.getElementById('po-scroll');
  if (!box) return;
  if (window.innerWidth < 700) { box.style.maxHeight = ''; return; }
  const top = box.getBoundingClientRect().top + (window.scrollY || 0);
  box.style.maxHeight = Math.max(300, window.innerHeight - top - 14) + 'px';
}
window.addEventListener('resize', poFit);

// ── a company tab's short name ──
async function poRenameTab() {
  const rows = poRows().filter(r => r.tab === po.tab && r.company);
  const fulls = [...new Set(rows.map(r => String(r.company).trim()))];
  if (!fulls.length) return;
  const v = await promptDialog({ title: 'Short name for this tab', message: fulls.join(' / ') + ' - leave it empty to go back to the app\'s own short name.', defaultValue: poShort(fulls[0]), confirmText: 'Save' });
  if (v === null || v === undefined) return;
  showSaving(true);
  try {
    let map = po.shortMap;
    for (const f of fulls) { const r = await api('PUT', '/api/po-register/short-name', { company: f, short: String(v).trim() }); map = r.short_names || map; }
    po.shortMap = map;
    po.tab = poTabKey(fulls[0]);
    try { localStorage.setItem('sa_po_tab', po.tab); } catch (e) { /* private mode */ }
    poRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── the delivery form's PO No. (owner, 2026-12-22) ──
// A product delivered again on a new PO has no new job card: the PM records the delivery on the older job card and picks
// the PO here. The box offers this company and product's PO lines that are not delivered; the number typed or picked
// decides which line the delivery is on (poAllot).
async function poFillPick(jobIds) {
  const dl = document.getElementById('po-dl-deliv');
  if (!dl) return;
  if (!po.loaded) await poLoad();
  const mine = jobs.filter(j => jobIds.map(Number).includes(Number(j.id)));   // the product's old job cards decide which PO lines are done
  if (!(await oldJobsBring(rows => rows.filter(x => mine.some(j => poNorm(j.client) === poNorm(x.client) && poNorm(j.name) === poNorm(x.name)))))) return;
  const js = poJobsAll().filter(j => jobIds.map(Number).includes(Number(j.id)));
  const same = r => js.some(j => poNorm(j.client) === poNorm(r.company) && poNorm(j.name) === poNorm(r.product));
  const open = poRows().filter(r => r.kind === 'entry' && r.po_no && r.status !== 'done' && same(r));
  dl.innerHTML = open.map(r => `<option value="${esc(r.po_no)}">${esc(`${r.product} · PO qty ${r.qty || '-'}${r.delivered ? ` · ${poFmt(r.delivered)} delivered` : ''}${poDateOf(r.e) ? ' · ' + fmtDMY(poDateOf(r.e)) : ''}`)}</option>`).join('');
}
