function renderUserChip() {
  const chip = document.getElementById('user-chip');
  if (!currentUser) { chip.style.display = 'none'; return; }
  chip.style.display = 'flex';
  document.getElementById('user-name').textContent = currentUser.name || currentUser.email;
  document.getElementById('user-role-pill').textContent = myRoles().map(roleLabel).join(' + ');
  const leaveBtn = document.getElementById('person-leave-btn');
  if (leaveBtn) leaveBtn.style.display = currentUser.person_id ? '' : 'none';
  const pic = document.getElementById('user-pic');
  if (currentUser.picture) { pic.src = currentUser.picture; pic.style.display = 'block'; }
  else { pic.style.display = 'none'; }
  // Tab gating: each top-bar tab follows its Access Register row (see tabAllowed).
  // Not allowed = hidden, so "Hidden" in the register really means hidden.
  syncTopTabs();
  const op = isOperator(), sm = isStoreManager(), fin = isFinance();
  // Trash card — gated by trash_view (default admin/ceo, was previously
  // just "anyone who isn't an operator," which let PM/Store Manager/
  // Finance see it too even though the server never actually allowed
  // them in). Admin can act (restore / empty) via trash_admin; CEO
  // browses only.
  startBtnAccess();       // hide / disable buttons by their Access Register row
  startMobileTableCards(); // phones: report / History tables as one card per row
  applyReportsAccess();   // Reports cards + sidebar items follow their Access Register rows (also sets the Archive card)
  // CEOs see a read-only version of the app — flip a body class so the CSS
  // rule below hides every element tagged .ceo-hide in one go. Store Manager
  // gets the same .ceo-hide treatment on Jobs (read-only for them too), and
  // Production Manager gets it on Inventory.
  const holdsWrites = canWriteJobs() || canWriteInventory();   // a CEO / Finance account granted Edit rows gets the writable UI
  document.body.classList.toggle('role-ceo', isCeo() && !holdsWrites);
  document.body.classList.toggle('role-store-manager', sm);
  document.body.classList.toggle('role-production-manager', isProductionManager());
  document.body.classList.toggle('role-operator', op);
  document.body.classList.toggle('role-finance', fin && !holdsWrites);
  if (fin) ensureRoleBlockMessages();
  // Capability-driven read-only locks — a user who holds BOTH a jobs-side
  // and inventory-side role keeps write access to both. Lock Jobs writes
  // only when the user can VIEW jobs but not write them; likewise Inventory.
  // (CEO/operator read-only is handled by their own body classes above.)
  const lockJobs = !isCeo() && !op && !canWriteJobs();
  const lockInventory = !isCeo() && !op && !canWriteInventory();
  document.body.classList.toggle('role-lock-jobs', lockJobs);
  document.body.classList.toggle('role-lock-inventory', lockInventory);
  // Finance features: one Access Register row each.
  document.body.classList.toggle('role-no-sale-report', !hasPerm('rpt_sale_report', 'view'));
  document.body.classList.toggle('role-no-sale-totals', !hasPerm('rpt_sale_report_totals', 'view'));
  document.body.classList.toggle('role-no-sale-company', !hasPerm('rpt_sale_report_company', 'view'));
  document.body.classList.toggle('role-no-products-tab', !hasPerm('products_tab_access', 'view'));
  document.body.classList.toggle('role-no-products-rate', !hasPerm('products_btn_rate', 'view'));
  document.body.classList.toggle('role-no-products-revenue', !hasPerm('products_btn_revenue', 'view'));
  renderAppDate();
}

// Google Identity Services — renders the official Sign In button into our
// container. The callback fires with an ID token credential; we POST it to
// our backend to exchange for a session cookie.
function setupGoogleSignIn() {
  const tryInit = () => {
    if (!window.google || !window.google.accounts || !window.google.accounts.id) {
      setTimeout(tryInit, 100); return;
    }
    const cid = (window.__SA_CONFIG__ || {}).googleClientId;
    if (!cid) {
      document.getElementById('login-error').textContent = 'Sign-in unavailable: GOOGLE_CLIENT_ID is not configured on the server.';
      document.getElementById('login-error').style.display = 'block';
      return;
    }
    google.accounts.id.initialize({ client_id: cid, callback: onGoogleCredential });
    google.accounts.id.renderButton(document.getElementById('google-signin-btn'),
      { theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular' });
  };
  tryInit();
}
async function onGoogleCredential(response) {
  try {
    const out = await api('POST', '/api/auth/google', { credential: response.credential });
    currentUser = out.user;
    // A shared login: the session's person and the PIN screen come from /api/auth/me.
    try { const me = await api('GET', '/api/auth/me'); if (me && me.user) currentUser = me.user; } catch (e) { /* keep the sign-in's */ }
    if (currentUser.shared_login && !currentUser.person_id) { hideLogin(); showPersonGate(); return; }
    // Client users never see the internal app — route straight to portal.
    if (isClient()) {
      showClientPortal();
      renderUserChip();
      await loadClientJobs();
      hideLoadingScreen();
      return;
    }
    hideLogin();
    // Load this session's effective permissions BEFORE anything renders a
    // write button — canWriteJobs()/canWriteInventory()/etc. all read from
    // this, so rendering first would flash "no write access" for a real
    // admin/PM/store-manager until it caught up.
    await loadEffectivePermissions();
    renderUserChip();
    // Operators don't have permission to read inventory; skip the call so it
    // doesn't 403 in their console. Store Manager lands on Inventory; Operator
    // lands on Station; everyone else stays on Jobs (default).
    loadUserNames();
    await Promise.all(startupLoaders());
    if (isOperator())            setMode('station');
    else if (isStoreManager())   setMode('inventory');
    else if (hasRole('ceo') && tabAllowed('dashboard')) setMode('dashboard');   // the CEO opens on the Dashboard (owner, 2026-10-26)
    else if (!tabAllowed('jobs')) setMode(firstAllowedTab());   // e.g. Procurement -> Carton Shippers
    // Staying on the default Jobs tab never calls setMode(), so the page was never marked data-mode="jobs" - and the
    // Ready notices (shown only on Jobs, by CSS) stayed hidden until another tab was opened and closed (owner, 2026-11-20).
    if (!document.body.dataset.mode) { document.body.dataset.mode = mode; fitTopbar(); }   // the menu's own row depends on the page
    syncJobsNewBtn();
    // Signing in on the page (not a reload) never reached init()'s start-up, so this page had no minute poll and no
    // live updates until it was reloaded (owner, 2026-12-15).
    startSmartPolling();
    startLiveUpdates(); oldJobsPreload();
    hideLoadingScreen();
  } catch (e) {
    const err = document.getElementById('login-error');
    err.textContent = e.message || 'Sign-in failed.';
    err.style.display = 'block';
  }
}
async function logout() {
  try { await api('POST', '/api/auth/logout'); } catch {}
  await jobsCacheClear();   // nothing of this login left in the browser (owner, 2026-11-27)
  if (liveSource) { liveSource.close(); liveSource = null; liveUp = false; }   // the next sign-in opens its own
  currentUser = null;
  showLogin();
}

// ── Shared login: who are you? (owner, 2026-12-22) ─────────────
// A login two or more employees share asks each one to pick their name and enter their 4-digit PIN after sign-in;
// the app then works as that person (their name on everything they do) until they press Switch person.
let _personGateOpen = false;
async function showPersonGate(msg) {
  if (_personGateOpen) return;
  _personGateOpen = true;
  hideLoadingScreen();
  // Only the PIN (owner, 2026-12-22: "it should just ask for pin ok so 1 employee doesnt know that another have this
  // same email too") - no names, no "shared". The 4th digit goes in by itself; Enter does too.
  const el = document.createElement('div');
  el.id = 'person-gate';
  el.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(30,10,10,.72);display:flex;align-items:center;justify-content:center;padding:16px;';
  el.innerHTML = `<form onsubmit="event.preventDefault(); personGateEnter()" style="background:#fff;border-radius:16px;max-width:380px;width:100%;padding:22px 22px 18px;box-shadow:0 20px 60px rgba(0,0,0,.35);box-sizing:border-box;">
    <div style="font-size:18px;font-weight:800;color:var(--text);text-align:center;">Enter your PIN</div>
    <div style="font-size:13px;color:var(--text2);margin:4px 0 14px;text-align:center;">Your own 4-digit PIN</div>
    <input type="password" id="pg-pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="••••"
      oninput="this.value = this.value.replace(/\\D/g, '').slice(0, 4); document.getElementById('pg-msg').textContent = ''; if (this.value.length === 4) personGateEnter()"
      style="display:block;width:100%;box-sizing:border-box;font-size:28px;letter-spacing:.5em;text-align:center;padding:10px;">
    <button type="submit" id="pg-go" class="btn btn-primary" style="display:block;width:100%;margin-top:12px;padding:12px;font-size:16px;font-weight:800;">Enter</button>
    <div id="pg-msg" style="color:#b91c1c;font-size:13px;min-height:18px;margin-top:10px;text-align:center;">${esc(msg || '')}</div>
    <div style="display:flex;justify-content:center;margin-top:4px;"><button type="button" class="btn btn-sm" onclick="logout().then(() => location.reload())">Sign out</button></div>
  </form>`;
  document.body.appendChild(el);
  setTimeout(() => { const i = document.getElementById('pg-pin'); if (i) i.focus(); }, 50);
}
let _personGateBusy = false;
async function personGateEnter() {
  const inp = document.getElementById('pg-pin'), msg = document.getElementById('pg-msg'), go = document.getElementById('pg-go');
  const pin = String((inp && inp.value) || '').trim();
  if (!/^\d{4}$/.test(pin)) { msg.textContent = 'Enter your 4-digit PIN'; return; }
  if (_personGateBusy) return;
  _personGateBusy = true;
  if (go) { go.disabled = true; go.textContent = 'Checking…'; }
  try {
    await apiSend('POST', '/api/person/enter', { pin });
    try { sessionStorage.removeItem('sa_dt_who'); } catch (e) { /* private mode */ }
    if (go) go.textContent = 'Opening…';
    location.reload();   // a fresh start as this person - every list and name comes from the server again
  } catch (e) {
    msg.textContent = e.message;
    if (inp) { inp.value = ''; inp.focus(); }
    if (go) { go.disabled = false; go.textContent = 'Enter'; }
    _personGateBusy = false;
  }
}
async function personLeave() {
  const ok = await confirmDialog({ title: 'Switch person?', message: 'You leave this login for the next person - they enter their own PIN. The login itself stays signed in.', confirmText: 'Switch person' });
  if (!ok) return;
  try { await apiSend('POST', '/api/person/leave'); } catch (e) { notify('Error: ' + e.message); return; }
  try { sessionStorage.removeItem('sa_dt_who'); } catch (e) { /* private mode */ }
  await jobsCacheClear();
  location.reload();
}

