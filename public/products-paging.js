// ── Product Rate -> Products in pages (owner, 2026-12-28) ─────────────────────────────────────
// The Products tab drew every product at once (over 1,100 cards), which froze the app for seconds. It shows one page of
// cards now, with Previous / Next and a page picker under the list, like the Jobs tab (jobs-paging.js: pagerHtml).
// The search, the filters and the counts still go over every product: refilterProductsGrid (index.html) works out the
// whole list and asks here for the part to draw. A card keeps its number in the WHOLE list (data-ptile), because its
// buttons find their product by that number.
'use strict';

const PRODUCTS_PER_PAGE = 25;
const productsPage = { n: 1, pages: 1, key: '' };

// Where the page to draw starts. Another search or filter starts at page 1, at the top of the list.
function productsPageFrom(total) {
  const key = JSON.stringify(productsFilter);
  if (key !== productsPage.key) {
    const first = !productsPage.key;
    productsPage.key = key; productsPage.n = 1;
    const grid = document.getElementById('products-grid');
    if (grid && !first) grid.scrollTop = 0;
  }
  productsPage.pages = Math.max(1, Math.ceil(total / PRODUCTS_PER_PAGE));
  productsPage.n = Math.min(Math.max(1, productsPage.n), productsPage.pages);
  return (productsPage.n - 1) * PRODUCTS_PER_PAGE;
}
function productsPagerDraw(from, shown, total) {
  const el = document.getElementById('products-pager');
  if (!el) return;
  const many = productsPage.pages > 1 && productsSub === 'products';
  el.style.display = many ? '' : 'none';
  el.innerHTML = many ? pagerHtml(productsPage, from, shown, total, 'productsGoPage') : '';
}
function productsPagerHide() { const el = document.getElementById('products-pager'); if (el) el.style.display = 'none'; }

// Cards with a change not saved yet (their yellow "Changed - save it?" bar shows).
function productsUnsaved() { return [...document.querySelectorAll('#products-grid [data-pt-save]')].filter(b => b.style.display === 'flex').length; }
async function productsGoPage(n) {
  const unsaved = productsUnsaved();
  if (unsaved && !(await confirmDialog({
    title: 'Leave this page without saving?',
    message: `${unsaved === 1 ? 'One product here has a change' : unsaved + ' products here have changes'} not saved yet. Going to another page loses ${unsaved === 1 ? 'it' : 'them'}.`,
    danger: true, confirmText: 'Leave without saving', cancelText: 'Stay here',
  }))) {
    const pick = document.querySelector('#products-pager select');
    if (pick) pick.value = String(productsPage.n);
    return;
  }
  productsPage.n = n;
  refilterProductsGrid();
  const grid = document.getElementById('products-grid');
  const bar = document.querySelector('.topbar');   // it stays at the top, over the list
  if (fitBox) pageScrollTo(0);   // the list scrolls in its own box (fit-screen.js)
  else if (grid) window.scrollTo(0, grid.getBoundingClientRect().top + window.scrollY - (bar ? bar.offsetHeight : 0) - 12);
}
// Turns to a product's page and shows its card - a product just added has no sales, so it stands on the last page.
function productsShowTile(key) {
  const i = __productGroupsCache.findIndex(g => g.key === key);
  if (i < 0) return;   // hidden by a filter
  const page = Math.floor(i / PRODUCTS_PER_PAGE) + 1;
  if (page !== productsPage.n) { productsPage.n = page; refilterProductsGrid(); }
  const card = document.querySelector(`#products-grid [data-ptile="${i}"]`);
  if (card) requestAnimationFrame(() => card.scrollIntoView({ block: 'center' }));
}

// The old jobs and the dies arrive a little after the tab opens, and the list is drawn again with them. That waits
// while someone is in the middle of something: a change not saved, a box being typed in, or a window open (its
// buttons know their product by its number, which the new list can change).
let _productsRedraw = 0;
function productsBusy() {
  const grid = document.getElementById('products-grid'), at = document.activeElement;
  return productsUnsaved() > 0 || !!document.querySelector('#modal-root .overlay, #dialog-root > *')
    || !!(grid && at && grid.contains(at) && at.matches('input:not([type="checkbox"]), textarea, select'));
}
function productsRedrawSoon(wait = 150) {
  clearTimeout(_productsRedraw);
  _productsRedraw = setTimeout(() => {
    if (mode !== 'products') return;   // opening the tab draws it with everything
    if (productsSub === 'products' && productsBusy()) productsRedrawSoon(1000);
    else renderProductsTab();
  }, wait);
}
