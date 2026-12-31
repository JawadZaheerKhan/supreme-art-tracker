// ── Modals ────────────────────────────────────────────────────
function openModal(html) { document.getElementById('modal-root').innerHTML=`<div class="overlay" id="overlay" onmousedown="overlayDown(event)" oninput="this.dataset.typed='1'" onclick="overlayClick(event)">${html}</div>`; }
// Smooth scrolling in a job card (owner, 2026-10-27). (1) While a window is
// open, the animations running behind it are paused - watched on the modal
// root, so any way a window opens or closes counts. One by one, not with a
// CSS rule: a rule on every element restyled the whole list on each open and
// close, 1-2 s with 1,200+ jobs (owner, 2026-10-31). (2) A Track-view stage
// machine only animates while it's on screen (sm-off otherwise).
(function smoothScrollWatch() {
  const root = document.getElementById('modal-root');
  if (root && typeof MutationObserver !== 'undefined') {
    let paused = null;
    const sync = () => {
      const open = !!root.querySelector('.overlay');
      document.body.classList.toggle('modal-open', open);
      if (open && !paused) {
        paused = document.getAnimations().filter(a => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest('.main'));
        paused.forEach(a => a.pause());
      } else if (!open && paused) {
        paused.forEach(a => { try { a.play(); } catch (e) { /* its element was redrawn */ } });
        paused = null;
      }
    };
    new MutationObserver(sync).observe(root, { childList: true });
    sync();
  }
  if (typeof IntersectionObserver === 'undefined' || typeof MutationObserver === 'undefined') return;
  const io = new IntersectionObserver(es => { for (const e of es) e.target.classList.toggle('sm-off', !e.isIntersecting); }, { rootMargin: '150px' });
  const seen = new WeakSet();
  const watch = node => {
    const list = node.matches && node.matches('.stage-machine') ? [node] : (node.querySelectorAll ? node.querySelectorAll('.stage-machine') : []);
    for (const el of list) if (!seen.has(el)) { seen.add(el); el.classList.add('sm-off'); io.observe(el); }
  };
  watch(document.body);
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) watch(n); })
    .observe(document.body, { childList: true, subtree: true });
})();
function closeModal() {
  document.getElementById('modal-root').innerHTML='';
  selSection=null;
  if (typeof _mgrLockObserver !== 'undefined' && _mgrLockObserver) { _mgrLockObserver.disconnect(); _mgrLockObserver = null; }
  // Any modal close drops the pending "auto-join group after save" intent.
  // saveAdd/saveEdit have already read + cleared it before their closeModal
  // call, so this only matters when the user cancels a Duplicate modal
  // opened via createNextJobInGroup — without this reset the intent would
  // leak into the next unrelated New Job or Duplicate save.
  _pendingGroupName = null;
  // An entry made from the job card may take a NO ENTRY sign off the Line Clearance Log behind it.
  if (typeof lcRedrawSigns === 'function') setTimeout(lcRedrawSigns, 0);
}
// A click beside a window closes it - but not one with something typed in it (owner, 2026-12-25: "we write in Stock
// Out Bulk, click on a side, it is gone and we write it again"): Cancel closes that one. A click that only ended
// beside it (text selected in a box, the mouse let go outside) never did close it.
let _overlayDownOnIt = false;
function overlayDown(e) { _overlayDownOnIt = e.target.id === 'overlay'; }
function overlayClick(e) {
  if (e.target.id !== 'overlay' || !_overlayDownOnIt) return;
  _overlayDownOnIt = false;
  if (e.target.dataset.typed === '1') { notify('Not closed - something is typed in it. Use Cancel to close it.'); return; }
  closeModal();
}

