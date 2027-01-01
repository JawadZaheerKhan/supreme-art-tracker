// Fixed screen (owner, 2026-12-27): on a computer or tablet the top bar, tabs, filters and tiles stay where they are
// and only the list or table scrolls, in its own box. If a screen is too small to leave the list a useful height, or it
// is a phone, the page scrolls as a whole instead.
const FIT_MIN_WIDTH = 700;    // narrower = phone
const FIT_MIN_LIST = 200;     // px a list of cards needs
const FIT_MIN_TABLE = 170;    // px a report table needs
let fitBox = null;            // what scrolls now; null = the page itself

const fitShown = el => !!el && el.offsetParent !== null;
// The list of the open page (reports have their own rule in fitReports).
function fitListOf(mode) {
  const all = sel => [...document.querySelectorAll(sel)].find(fitShown) || null;
  if (mode === 'jobs') return all('#jobs-list');
  if (mode === 'inventory') return all('#inventory-list .carton-tablewrap') || all('#inventory-list');
  if (mode === 'products') return all('#products-sub-panel .table-box') || all('#products-grid, #products-sub-panel');
  if (mode === 'users') return all('#users-mode .inventory-list');
  if (mode === 'client-view') return all('#client-view-list');
  if (mode === 'design-tasks' || mode === 'production-planning') {
    const table = all(`#${mode}-mode table`);
    const row = table && table.tHead && table.tHead.rows[0];   // two heading rows: the second stays right under the first
    if (row && table.tHead.rows[1]) table.style.setProperty('--head-1', row.offsetHeight + 'px');
    return table && table.parentElement;
  }
  // Any other page with one table in its own box: that table fills the screen.
  const boxes = [...document.querySelectorAll('.main :is(.table-box, .report-scroll-wrap)')].filter(b => fitShown(b) && !b.closest('#station-mode, #dashboard-mode'));
  return boxes.length === 1 ? boxes[0] : null;
}
// Height of whatever comes after the list on the page (the pager, a note).
function fitBelow(el, root) {
  let h = 0;
  for (let n = el; n && n !== root; n = n.parentElement) {
    const end = n.getBoundingClientRect().bottom;
    let last = end;
    for (let s = n.nextElementSibling; s; s = s.nextElementSibling) {
      if (fitShown(s) && getComputedStyle(s).position !== 'fixed') last = Math.max(last, s.getBoundingClientRect().bottom);
    }
    h += last - end;
  }
  return h;
}
function fitSet(el, prop, value) { if (el.style[prop] !== value) el.style[prop] = value; }
function fitRelease(el) {
  el.classList.remove('fit-box');
  fitSet(el, 'maxHeight', '');
}
function fitReports() {
  const layout = [...document.querySelectorAll('#reports-mode .reports-layout')].find(fitShown);
  if (!layout) return null;
  const content = layout.querySelector('.reports-content');
  const top = layout.getBoundingClientRect().top + window.scrollY;
  const room = window.innerHeight - top - 8;
  if (room < 360) return null;
  layout.classList.add('fit-layout');
  fitSet(layout, 'height', Math.floor(room) + 'px');
  // One table: it scrolls, its filters stay. Several: the report's whole right side scrolls, with one scroll bar, and
  // each table's heading stays at the top while its rows pass (.fit-many).
  const wraps = [...content.querySelectorAll('.report-scroll-wrap')].filter(w => fitShown(w) && !w.parentElement.closest('.report-scroll-wrap'));
  content.classList.toggle('fit-many', wraps.length !== 1);
  if (wraps.length !== 1) { wraps.forEach(fitRelease); return content; }
  const box = wraps[0], bottom = content.getBoundingClientRect().bottom - parseFloat(getComputedStyle(content).paddingBottom);
  const free = Math.floor(bottom - (box.getBoundingClientRect().top + content.scrollTop) - fitBelow(box, content) - 2);
  if (free < FIT_MIN_TABLE) { fitRelease(box); content.classList.add('fit-many'); return content; }
  box.classList.add('fit-box');
  fitSet(box, 'maxHeight', free + 'px');
  return box;
}
// Jobs on a laptop: Ready cartons, Ready and Warnings stand in one column on the left; this says how far down
// the Warnings start.
function fitNotices() {
  const shown = ['ship-noti', 'ready-noti', 'warn-noti'].some(id => {
    const el = document.getElementById(id);
    return el && getComputedStyle(el).display !== 'none' && el.childElementCount;
  });
  document.body.classList.toggle('jobs-side', shown);
  const h = document.getElementById('right-notis').offsetHeight;
  document.documentElement.style.setProperty('--notis-h', (h ? h + 8 : 0) + 'px');
}
function fitScreen() {
  const mode = document.body.dataset.mode;
  if (mode === 'store' && typeof storeFrameFit === 'function') storeFrameFit();
  if (mode === 'jobs') fitNotices();
  const list = fitListOf(mode);
  const wide = window.innerWidth >= FIT_MIN_WIDTH;
  let box = null;
  if (!wide || mode !== 'reports') {
    document.querySelectorAll('.fit-layout').forEach(l => { l.classList.remove('fit-layout'); l.style.height = ''; l.querySelectorAll('.fit-many').forEach(c => c.classList.remove('fit-many')); l.querySelectorAll('.fit-box').forEach(fitRelease); });
  }
  if (wide && mode === 'reports') box = fitReports();
  else if (wide && list) {
    const page = list.closest('.main');
    const top = list.getBoundingClientRect().top + window.scrollY;
    const free = Math.floor(window.innerHeight - top - fitBelow(list, page) - 10);
    if (free >= FIT_MIN_LIST) {
      list.classList.add('fit-box');
      fitSet(list, 'maxHeight', free + 'px');
      box = list;
    }
  }
  if (list && !box) fitRelease(list);
  if (fitBox && fitBox !== box && fitBox !== list) fitRelease(fitBox);
  fitBox = box;
  document.body.classList.toggle('fit-screen', !!box);
  longTables();   // long-tables.js: only the rows near the screen take part
}
let _fitQueued = false;
function fitSoon() {
  if (_fitQueued) return;
  _fitQueued = true;
  requestAnimationFrame(() => { _fitQueued = false; fitScreen(); });
}

// Where the open page is scrolled to, and going back there: the "Back to report" bars keep their place with these.
function pageScrollY() { return (fitBox ? fitBox.scrollTop : window.scrollY) || 0; }
function pageScrollTo(y) {
  fitScreen();
  if (fitBox) fitBox.scrollTop = y;
  window.scrollTo(0, fitBox ? 0 : y);
}

// The wheel works over the empty sides and the filters too, not only over the list.
document.addEventListener('wheel', e => {
  if (!fitBox || e.ctrlKey || e.shiftKey || e.defaultPrevented || !e.deltaY) return;
  if (!(e.target instanceof Element) || !e.target.closest('.main, body') || e.target.closest('select, textarea, #modal-root, #calc-popover')) return;
  for (let n = e.target; n && n !== document.body; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return;   // it scrolls by itself
  }
  const step = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? fitBox.clientHeight : 1;
  fitGlide(e.deltaY * step);
}, { passive: true });
// The list moves smoothly there too, as it does under the mouse, instead of jumping.
let _glide = null;
function fitGlide(by) {
  const box = fitBox, running = _glide && _glide.box === box;
  const to = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, (running ? _glide.to : box.scrollTop) + by));
  if (running) { _glide.to = to; return; }
  const g = _glide = { box, to };
  const move = () => {
    if (_glide !== g) return;
    const left = g.to - box.scrollTop, before = box.scrollTop;
    box.scrollTop += Math.abs(left) < 4 ? left : left * 0.3;
    if (Math.abs(g.to - box.scrollTop) < 1 || box.scrollTop === before) _glide = null; else requestAnimationFrame(move);
  };
  requestAnimationFrame(move);
}

window.addEventListener('resize', fitSoon);
window.addEventListener('afterprint', fitSoon);
{
  const size = new ResizeObserver(fitSoon), drawn = new MutationObserver(fitSoon);
  document.querySelectorAll('.main:not(#station-mode, #store-mode, #factory-mode)').forEach(m => {
    size.observe(m);
    drawn.observe(m, { childList: true, subtree: true });
  });
  ['.topbar', '#ship-noti', '#ready-noti', '#warn-noti'].forEach(s => { const el = document.querySelector(s); if (el) size.observe(el); });
}
fitSoon();
