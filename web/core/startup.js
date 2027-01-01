// ── App intro ("Round Logo: Sliding Name") ─────────────────────
// The logo settles over 0.9s, the name finishes sliding in ~1.45s in, then
// this holds a beat before fading. Guarantees the loading screen stays up
// that long even on a fast connection where auth/data resolve almost
// instantly, so the animation is never cut off mid-motion. Click anywhere
// on it to skip straight to the app once data is actually ready.
const introReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const INTRO_MIN_MS = introReducedMotion ? 300 : 2600;
let introSkip;
const introMinTime = new Promise(resolve => {
  introSkip = resolve;
  setTimeout(resolve, INTRO_MIN_MS);
});
(function () {
  const el = document.getElementById('loading-screen');
  if (el) el.addEventListener('click', () => introSkip(), { once: true });
  // Lock page scroll for the intro's duration. Without this, the real app
  // (jobs list etc.) loads and renders UNDERNEATH the overlay while it
  // plays — if that content is taller than the viewport, a scrollbar
  // appears mid-intro and eats a few px off the viewport width. Since the
  // intro is centered via position:fixed on the viewport, that shows up
  // as a visible nudge to the left right as the overlay fades away.
  // Locking scroll now (before any of that content loads) and restoring
  // it only once the fade-out is fully done keeps the viewport width
  // constant for the intro's entire lifetime, so it never happens.
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
})();
// The bar at the top while the app's data is still on its way (see init).
function showStillLoadingBar(on) {
  let el = document.getElementById('still-loading-bar');
  if (!on) { if (el) el.remove(); return; }
  if (el) return;
  el = document.createElement('div');
  el.id = 'still-loading-bar';
  el.setAttribute('role', 'status');
  el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2000;background:#fef3c7;color:#92400e;border-bottom:1px solid #f59e0b;font-weight:700;font-size:13px;text-align:center;padding:6px 12px;';
  el.textContent = 'Still loading jobs… the internet or the server is slow right now - the lists fill in by themselves.';
  document.body.appendChild(el);
}
function hideLoadingScreen() {
  introMinTime.then(() => {
    const el = document.getElementById('loading-screen');
    if (!el) return;
    el.classList.add('intro-fade-out');
    setTimeout(() => {
      el.style.display = 'none';
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    }, 400);
  });
}

// Login names (owner, 2026-12-15): "done by" shows the name set in Users (else Google's), not the email.
let userNamesByEmail = new Map();
async function loadUserNames() {
  try {
    const list = await api('GET', '/api/user-names');
    userNamesByEmail = new Map((list || []).map(x => [String(x.email || '').toLowerCase(), x.name]));
  } catch (e) { /* the part before the @ then */ }
  loadPersonCodes();
}
// Employee codes (owner, 2026-12-28: "operator codes should be written here and everywhere with it so we know who did
// it - except on the job card"): Users -> Employees' Code, shown beside the name.
let personCodesByName = new Map();
async function loadPersonCodes() {
  try {
    const list = await api('GET', '/api/person-codes');
    personCodesByName = new Map((list || []).map(x => [String(x.name || '').trim().toLowerCase(), String(x.code || '').trim()]));
  } catch (e) { /* names without codes then */ }
}
function personCodeOf(name) { return personCodesByName.get(String(name || '').trim().toLowerCase()) || ''; }
// "Name (CODE)" - also for "Name · Machine (Stage)" / "A / B": each person's name gets its code.
function withPersonCode(s) {
  const t = String(s == null ? '' : s);
  if (!t || !personCodesByName.size) return t;
  const one = n => { const c = personCodeOf(n); return c && !n.includes('(' + c + ')') ? `${n} (${c})` : n; };
  const cut = t.indexOf(' · ');
  const head = cut >= 0 ? t.slice(0, cut) : t, rest = cut >= 0 ? t.slice(cut) : '';
  return head.split(' / ').map(x => { const lead = x.match(/^\s*/)[0], tail = x.match(/\s*$/)[0]; return lead + one(x.trim()) + tail; }).join(' / ') + rest;
}
// The code as a small grey tag after a name (HTML).
function personCodeTag(name) { const c = personCodeOf(name); return c ? ` <span class="person-code" title="Employee code">${esc(c)}</span>` : ''; }
function userLabel(email) {
  const em = String(email || '').trim();
  if (!em) return '';
  const hit = userNamesByEmail.get(em.toLowerCase());
  if (hit) return hit;
  const u = (typeof usersList !== 'undefined' && Array.isArray(usersList)) ? usersList.find(x => String(x.email || '').toLowerCase() === em.toLowerCase()) : null;
  return (u && (u.display_name || u.name)) || em.split('@')[0];
}
// ── Init ──────────────────────────────────────────────────────
// What the app loads before it opens. Used by init() and by onGoogleCredential(): signing in on the page used to leave out
// the machines, product rates, merged names and company settings until a refresh (owner, 2026-12-26).
function startupLoaders() {
  const loaders = [loadJobs(), loadPrintingMachines(), loadMachineRoster(), loadProductNames(), loadCompanyTols()];
  // Finance reference data (Product Rate / aliases / Company Settings), only for roles that can see any of it.
  if (hasPerm('products_tab_access', 'view') || hasPerm('rpt_sale_report', 'view') || hasPerm('job_btn_pricing', 'view')) {
    loaders.push(loadProductRates(), loadProductAliases(), loadCompanySettings(), loadProductSpecials());
  }
  if (!isOperator()) loaders.push(loadInventory());
  return loaders;
}
async function init() {
  try {
    const { user } = await api('GET', '/api/auth/me');
    currentUser = user;
    if (user && user.shared_login && !user.person_id) { hideLogin(); showPersonGate(); return; }
    loadUserNames();
  } catch {
    let kicked = false;
    try { kicked = sessionStorage.getItem('sa_signed_out') === '1'; sessionStorage.removeItem('sa_signed_out'); } catch (e) {}
    showLogin(kicked ? 'You were signed out by an admin.' : undefined);
    hideLoadingScreen();
    return;
  }
  // Everything below is wrapped so hideLoadingScreen() always runs even if
  // something in here throws (e.g. a role-specific render bug) — otherwise
  // that role is stuck on the boot animation forever with no way to tell
  // what happened. This is exactly how operators got stuck on 2026-09-15:
  // an unguarded null-element access inside setMode('station') threw,
  // which skipped the hideLoadingScreen() call that used to sit right
  // after it with nothing to catch the throw.
  try {
    // Client users have their own portal shell — internal loaders (jobs,
    // inventory, printing machines) all 403 for them, so skip everything
    // and just fetch the filtered client jobs.
    if (isClient()) {
      showClientPortal();
      renderUserChip();
      await loadClientJobs();
      return;
    }
    hideLogin();
    // Same ordering reason as onGoogleCredential(): load effective
    // permissions before the first role-gated render.
    await loadEffectivePermissions();
    renderUserChip();
    // Operators can't read inventory (403), so skip the call for them.
    // Everyone else loads jobs + inventory in parallel.
    const loaders = startupLoaders();
    // Never stuck on the opening animation (owner, 2026-11-27): after 15 s the app shows with a "Still loading" bar
    // and fills in when the rest arrives.
    const slowT = setTimeout(() => { hideLoadingScreen(); showStillLoadingBar(true); }, 15000);
    try { await Promise.all(loaders); }
    finally { clearTimeout(slowT); showStillLoadingBar(false); }
    // Route to the same landing tab the login flow uses so a refresh
    // doesn't dump operators onto Jobs (which they can't even see) or
    // store managers onto the default Jobs view.
    if (isOperator())          setMode('station');
    else if (isStoreManager()) setMode('inventory');
    else if (hasRole('ceo') && tabAllowed('dashboard')) setMode('dashboard');   // the CEO opens on the Dashboard (owner, 2026-10-26)
    else if (!tabAllowed('jobs')) setMode(firstAllowedTab());   // e.g. Procurement -> Carton Shippers
    if (!document.body.dataset.mode) { document.body.dataset.mode = mode; fitTopbar(); }   // default Jobs tab: see onGoogleCredential
    syncJobsNewBtn();
    startSmartPolling();
    startLiveUpdates(); oldJobsPreload();
  } finally {
    hideLoadingScreen();
  }
}

