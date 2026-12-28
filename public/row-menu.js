// The "..." menu at the end of a row, for the buttons that are rarely used (Jawad and Hamza, 28 December 2026).
// Used by index.html (Inventory) and store/index.html (Inventory). Markup:
//   <details class="row-menu"><summary>...</summary><div class="row-menu-list"> buttons </div></details>
// The list is placed over the page, so a scrolling box cannot cut it off. One is open at a time; a click anywhere,
// Esc or scrolling closes it.
(() => {
  const closeAll = except => document.querySelectorAll('details.row-menu[open]').forEach(d => { if (d !== except) d.open = false; });
  document.addEventListener('toggle', ev => {
    const menu = ev.target;
    if (!menu.matches || !menu.matches('details.row-menu') || !menu.open) return;
    closeAll(menu);
    const list = menu.querySelector('.row-menu-list'), at = menu.getBoundingClientRect();
    const h = list.offsetHeight, below = at.bottom + 4;
    list.style.left = Math.max(8, at.right - list.offsetWidth) + 'px';
    list.style.top = (below + h > window.innerHeight - 8 ? Math.max(8, at.top - 4 - h) : below) + 'px';
  }, true);
  document.addEventListener('click', ev => {
    const inside = ev.target.closest && ev.target.closest('details.row-menu');
    closeAll(ev.target.closest && ev.target.closest('.row-menu-list button') ? null : inside);
  });
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    const open = document.querySelector('details.row-menu[open]');
    if (open) { closeAll(); open.querySelector('summary').focus(); }
  });
  document.addEventListener('scroll', () => closeAll(), true);
  window.addEventListener('resize', () => closeAll());
})();
