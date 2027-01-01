// Long tables stay quick (owner, 2026-12-27: "the scrolling is very laggy"). A table with hundreds of rows made the
// browser work through every row, box and button on each turn of the wheel. Now only the rows near the ones on screen
// take part; the rest keep their place, so the scroll bar, the ticks and what is typed stay as they are.
// Used by index.html (fit-screen.js calls longTables) and by store/index.html.
const LONG_ROWS = 200;     // a shorter table is left alone
const LONG_CHUNK = 15;     // rows shown or put away together
const LONG_AHEAD = 500;    // px kept ready above and below the screen
const _longTables = new Map();   // table -> { box, rows, chunks, a, b, sign }

function longBoxOf(table) {
  for (let n = table.parentElement; n && n !== document.body; n = n.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
  }
  return null;
}
function longRowsOf(table) { return [...table.tBodies].flatMap(b => [...b.rows]); }

// All rows back, as if this file was not here.
function longRelease(table) {
  const t = _longTables.get(table);
  if (!t) return;
  _longTables.delete(table);
  t.rows.forEach(r => r.classList.remove('lt-off'));
  table.querySelectorAll(':scope > .lt-pad, :scope > .lt-cols').forEach(e => e.remove());
  table.classList.remove('lt-on');
  t.box.classList.remove('lt-box');
}

// The columns keep the width all the rows together gave them, so they don't jump while scrolling.
function longColumns(table, rows) {
  const shown = r => [...r.cells].filter(c => c.offsetWidth);
  const count = Math.max(...rows.slice(0, 40).map(r => shown(r).reduce((n, c) => n + c.colSpan, 0)));
  const row = rows.find(r => { const c = shown(r); return c.length === count && c.every(x => x.colSpan === 1); });
  if (!row) return null;
  const cols = document.createElement('colgroup');
  cols.className = 'lt-cols';
  for (const c of shown(row)) {
    const col = document.createElement('col');
    col.style.setProperty('--w', c.getBoundingClientRect().width + 'px');
    cols.append(col);
  }
  return cols;
}
function longPad() {
  const pad = document.createElement('thead');   // not a tbody: the app's own code reads the tbody rows
  pad.className = 'lt-pad';
  pad.innerHTML = '<tr aria-hidden="true"><td colspan="99"></td></tr>';
  return pad;
}

function longSetUp(table, box, rows, sign) {
  const at = box.scrollTop;
  longRelease(table);
  const cols = longColumns(table, rows);
  if (!cols) return;
  // Chunks, never cutting through a cell that spans several rows.
  const starts = [0];
  let spanEnd = 0;
  rows.forEach((r, i) => {
    if (i - starts[starts.length - 1] >= LONG_CHUNK && i >= spanEnd) starts.push(i);
    for (const c of r.cells) if (c.rowSpan > 1) spanEnd = Math.max(spanEnd, i + c.rowSpan);
  });
  const tops = starts.map(i => rows[i].getBoundingClientRect().top);
  const end = rows[rows.length - 1].getBoundingClientRect().bottom;
  const t = { box, rows, sign, a: 0, b: starts.length - 1,
    chunks: starts.map((from, i) => ({ from, to: starts[i + 1] || rows.length, h: (i + 1 < starts.length ? tops[i + 1] : end) - tops[i] })) };
  table.style.setProperty('--lt-w', table.getBoundingClientRect().width + 'px');
  t.top = longPad(); t.bottom = longPad();
  table.prepend(cols);
  table.tBodies[0].before(t.top);
  table.tBodies[table.tBodies.length - 1].after(t.bottom);
  table.classList.add('lt-on');
  box.classList.add('lt-box');
  _longTables.set(table, t);
  if (box.scrollTop !== at) box.scrollTop = at;
}

function longShow(table, t) {
  const box = t.box.getBoundingClientRect(), start = t.top.getBoundingClientRect().top;
  const from = box.top - LONG_AHEAD, to = box.bottom + LONG_AHEAD;
  let a = -1, b = 0, y = start;
  t.chunks.forEach((c, i) => { if (y + c.h >= from && y <= to) { if (a < 0) a = i; b = i; } y += c.h; });
  if (a < 0) a = b = y < from ? t.chunks.length - 1 : 0;
  // The row being typed in stays.
  const typing = document.activeElement && table.contains(document.activeElement) && document.activeElement.closest('tr');
  const k = typing ? t.rows.indexOf(typing) : -1;
  if (k >= 0) { const c = t.chunks.findIndex(x => k < x.to); a = Math.min(a, c); b = Math.max(b, c); }
  if (a === t.a && b === t.b && t.drawn) return;
  // Heights as they are now (a row may have grown) of the ones about to be put away.
  for (let i = t.a; i <= t.b; i++) {
    if (i >= a && i <= b) continue;
    const c = t.chunks[i];
    c.h = t.rows[c.to - 1].getBoundingClientRect().bottom - t.rows[c.from].getBoundingClientRect().top;
  }
  t.chunks.forEach((c, i) => {
    const on = i >= a && i <= b;
    if (t.drawn && on === (i >= t.a && i <= t.b)) return;
    for (let r = c.from; r < c.to; r++) t.rows[r].classList.toggle('lt-off', !on);
  });
  const sum = list => list.reduce((n, c) => n + c.h, 0);
  t.top.style.setProperty('--h', sum(t.chunks.slice(0, a)) + 'px');
  t.bottom.style.setProperty('--h', sum(t.chunks.slice(b + 1)) + 'px');
  t.a = a; t.b = b; t.drawn = true;
}

// Looks over the open page's tables; call it after a page is drawn or changes size.
function longTables(root) {
  for (const table of [..._longTables.keys()]) if (!table.isConnected) _longTables.delete(table);
  const wide = window.innerWidth >= 700;   // on a phone the rows are cards
  for (const table of (root || document).querySelectorAll('table')) {
    const t = _longTables.get(table);
    if (table.offsetParent === null) continue;
    const rows = wide ? longRowsOf(table) : [];
    if (rows.length <= LONG_ROWS) { longRelease(table); continue; }
    const box = t && t.box.scrollHeight > t.box.clientHeight + 1 ? t.box : longBoxOf(table);
    if (!box) { longRelease(table); continue; }
    const same = t && t.box === box && t.sign === box.clientWidth && t.rows.length === rows.length && t.rows.every((r, i) => r === rows[i]);
    if (!same) longSetUp(table, box, rows, box.clientWidth);
    const now = _longTables.get(table);
    if (now) longShow(table, now);
  }
}
document.addEventListener('scroll', e => {
  for (const [table, t] of _longTables) if (t.box === e.target) longShow(table, t);
}, { capture: true, passive: true });

// Going to a row that is put away: bring it back first.
{
  const go = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...how) {
    const row = this.closest('tr.lt-off'), table = row && row.closest('table.lt-on'), t = table && _longTables.get(table);
    if (t) {
      const k = t.rows.indexOf(row), i = t.chunks.findIndex(c => k < c.to);
      const above = t.chunks.slice(0, i).reduce((n, c) => n + c.h, 0);
      t.box.scrollTop += t.top.getBoundingClientRect().top + above - t.box.getBoundingClientRect().top;
      longShow(table, t);
    }
    return go.apply(this, how);
  };
}
{
  const css = document.createElement('style');
  css.textContent = `@media screen {
    table.lt-on.lt-on.lt-on { table-layout: fixed !important; width: var(--lt-w) !important; min-width: 0 !important; max-width: none !important; }
    .lt-on > colgroup:not(.lt-cols) { display: none; }
    .lt-on > .lt-cols > col { width: var(--w); }
    .lt-on > * > tr.lt-off { display: none !important; }
    .lt-on > .lt-pad > tr > td { height: var(--h, 0px); padding: 0 !important; border: 0 !important; }
    .lt-box { overflow-anchor: none; }
    .lt-box textarea:not(:focus) { overflow: hidden; }   /* each scrollable box in a row costs time while the list moves */
  }
  @media print { .lt-pad { display: none; } }`;
  document.head.append(css);
}
