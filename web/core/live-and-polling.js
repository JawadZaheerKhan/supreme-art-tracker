// ── Smart polling ────────────────────────────────────────────
// Keeps the UI in sync across users WITHOUT keeping the Neon compute awake
// 24/7. Rules:
//   • Preview deploys: never auto-poll (manual Refresh only) — zero idle cost.
//   • Production: poll every 60s, but ONLY while the tab is visible AND the
//     user has interacted within the last 5 min. When hidden or idle, polling
//     stops so the DB can scale to zero. Returning (focus/visibility/activity)
//     triggers an immediate catch-up fetch.
//   • A tick is skipped while a modal or the station update screen is open, so
//     a background refresh never wipes something the user is typing.
const POLL_INTERVAL_MS = 60000;
const IDLE_LIMIT_MS    = 5 * 60 * 1000;
let lastActivity = Date.now();
let pollTimer = null;

function isPreviewEnv() { return (window.__SA_CONFIG__ || {}).vercelEnv === 'preview'; }
function modalOpen() {
  const root = document.getElementById('modal-root');
  return !!(root && root.children.length);
}
// Don't redraw over active input: any open modal, or the station update screen.
// typeof guards keep this safe on branches that don't have the station feature.
function pollWouldDisrupt() {
  if (modalOpen()) return true;
  if (typeof mode !== 'undefined' && mode === 'station' &&
      typeof stationView !== 'undefined' && stationView === 'update') return true;
  return false;
}
function pollTick() {
  if (!currentUser) return;                                  // signed out on this page
  if (document.visibilityState !== 'visible') return;       // hidden → let it sleep
  if (Date.now() - lastActivity > IDLE_LIMIT_MS) return;    // idle → let it sleep
  if (pollWouldDisrupt()) return;                            // mid-edit → skip this tick
  if (liveUp && Date.now() - liveLastRefresh < LIVE_SAFETY_POLL_MS) return;   // live updates on: every save arrives at once
  loadJobs({ fromPoll: true });
  loadInventory({ fromPoll: true });
}
let _pollListeners = false;
function startSmartPolling() {
  if (isPreviewEnv()) return;   // preview: manual refresh only
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(pollTick, POLL_INTERVAL_MS);
  if (_pollListeners) return;   // signing out and in again on one page: the listeners are already there
  _pollListeners = true;
  // Mark activity on real interaction so "idle" reflects actual use.
  ['mousedown','keydown','touchstart','scroll'].forEach(ev =>
    document.addEventListener(ev, () => { lastActivity = Date.now(); }, { passive: true }));
  // Coming back to the tab (or waking from idle) → refresh immediately.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { lastActivity = Date.now(); pollTick(); }
  });
}

// ── Live updates (owner, 2026-12-14) ──
// On the VPS the server tells every open page the moment anyone saves (GET /api/live, see live.js), and the page
// runs the same changed-only refresh as the poll at once - a Station queue shows a job that just moved without
// anyone tapping. Pages refresh a little apart (up to 0.7 s) so twenty tablets don't ask in the same instant.
// A hidden tab catches up when it is shown; mid-edit (a modal, the update screen) it waits until that closes.
// While connected the minute poll only runs as a 5-minute safety net. On Vercel /api/live answers 204, the
// browser gives up for good and the poll carries on as before.
const LIVE_SAFETY_POLL_MS = 5 * 60 * 1000;
let liveSource = null, liveUp = false, liveLastRefresh = 0, _liveT = null;
function startLiveUpdates() {
  if (liveSource || !window.EventSource || !currentUser) return;
  try { liveSource = new EventSource('/api/live'); } catch (e) { return; }
  liveSource.addEventListener('hello', () => { const was = liveUp; liveUp = true; if (!was && liveLastRefresh) liveRefreshSoon(); liveLastRefresh = Date.now(); });
  liveSource.addEventListener('change', () => liveRefreshSoon());
  liveSource.onerror = () => { liveUp = false; };          // the browser reconnects by itself (a 204 ends it)
  // Shown again after a change arrived while hidden (a locked phone, another tab): catch up now. The poll does this
  // too, but preview deploys have no poll.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && liveUp && liveLastRefresh === 0) liveRefreshSoon();
  });
}
function liveRefreshSoon() {
  clearTimeout(_liveT);
  _liveT = setTimeout(liveRefreshNow, 400 + Math.random() * 300);
}
function liveRefreshNow() {
  if (!currentUser) return;
  if (document.visibilityState !== 'visible') { liveLastRefresh = 0; return; }   // shown again -> pollTick runs
  if (pollWouldDisrupt()) { _liveT = setTimeout(liveRefreshNow, 3000); return; }
  liveLastRefresh = Date.now();
  loadJobs({ fromPoll: true }).then(() => {
    // The Station's job lists draw from `jobs` but aren't part of render(): draw them again, where they were.
    if (typeof mode !== 'undefined' && mode === 'station' && typeof stationView !== 'undefined'
        && (stationView === 'queue' || stationView === 'manager-queue') && !pollWouldDisrupt()) {
      const y = pageScrollY();
      try { stationRender(); } catch (e) { console.warn('station redraw', e); }
      pageScrollTo(y);
    }
  });
  if (!isOperator()) loadInventory({ fromPoll: true });   // operators can't read inventory (403)
}

// ── Signed out from Users -> out right away (owner, 2026-11-18) ──
// While signed in, the page asks the server every few seconds if this device is still signed in: every 4s while
// the tab is open and in use, every 30s when nobody has touched it for 5 minutes, and at once when the tab comes
// back into view. Logged out (Sessions / Block) -> the page reloads to the sign-in screen with nothing left on it.
const SESSION_CHECK_ACTIVE_MS = 4000, SESSION_CHECK_IDLE_MS = 30000;
let _sessionLastCheck = 0, _sessionChecking = false;
async function sessionCheck(force) {
  if (!currentUser || _sessionChecking) return;
  if (document.visibilityState !== 'visible') return;
  const gap = Date.now() - lastActivity > IDLE_LIMIT_MS ? SESSION_CHECK_IDLE_MS : SESSION_CHECK_ACTIVE_MS;
  if (!force && Date.now() - _sessionLastCheck < gap) return;
  _sessionChecking = true; _sessionLastCheck = Date.now();
  try {
    const r = await fetch('/api/auth/alive', { credentials: 'same-origin', cache: 'no-store' });
    if (r.status === 401 && currentUser) {
      try { sessionStorage.setItem('sa_signed_out', '1'); } catch (e) {}
      currentUser = null;
      await jobsCacheClear();   // signed out by an admin: the kept job list goes too
      location.reload();
    }
  } catch (e) { /* offline / server busy - try again next time */ }
  finally { _sessionChecking = false; }
}
setInterval(() => sessionCheck(false), 1000);
['mousedown', 'keydown', 'touchstart', 'scroll'].forEach(ev => document.addEventListener(ev, () => { lastActivity = Date.now(); }, { passive: true }));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sessionCheck(true); });
window.addEventListener('focus', () => sessionCheck(true));

init();
