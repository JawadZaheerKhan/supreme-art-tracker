// ── API calls ─────────────────────────────────────────────────
// ── Speed log ─────────────────────────────────────────────────────
// Owner, 2026-10-09: on an old PC, after a few job cards, saving one took
// 5-10 minutes. This keeps the time each slow step took (server calls over
// 1.5 s, list redraws over 0.3 s, every job-card save and print), with the
// page's memory and size at that moment, in THIS browser only (last 100).
// Ctrl+Shift+L shows them. Never sent anywhere; never breaks the app.
const SPEED_LOG_KEY = 'sa_speed_log';
function speedLog(step, ms, extra) {
  try {
    const mem = (performance && performance.memory) ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    const rows = JSON.parse(localStorage.getItem(SPEED_LOG_KEY) || '[]');
    rows.push({ t: new Date().toISOString(), step, ms: Math.round(ms), mem, nodes: document.getElementsByTagName('*').length, ...(extra || {}) });
    localStorage.setItem(SPEED_LOG_KEY, JSON.stringify(rows.slice(-100)));
  } catch (e) { /* storage blocked or full - the log is optional */ }
}
function openSpeedLog() {
  let rows = [];
  try { rows = JSON.parse(localStorage.getItem(SPEED_LOG_KEY) || '[]'); } catch (e) {}
  const s = ms => ms >= 60000 ? (ms / 60000).toFixed(1) + ' min' : (ms / 1000).toFixed(2) + ' s';
  const body = rows.slice().reverse().map(r => `<tr style="border-bottom:1px solid var(--border);">
      <td style="padding:4px 8px;white-space:nowrap;">${esc(fmtDMYT12(new Date(r.t)))}</td>
      <td style="padding:4px 8px;">${esc(r.step)}${r.detail ? ` <span style="color:var(--text2);font-size:11px;">${esc(r.detail)}</span>` : ''}</td>
      <td style="padding:4px 8px;text-align:right;font-weight:700;${r.ms >= 5000 ? 'color:#b91c1c;' : ''}">${s(r.ms)}</td>
      <td style="padding:4px 8px;text-align:right;">${r.mem == null ? '-' : r.mem + ' MB'}</td>
      <td style="padding:4px 8px;text-align:right;">${(r.nodes || 0).toLocaleString()}</td>
    </tr>`).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:860px;">
    <h2 style="margin:0 0 6px;font-size:17px;">Speed log (this computer)</h2>
    <div style="max-height:60vh;overflow:auto;border:1px solid var(--border);border-radius:8px;">
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead><tr style="background:var(--bg2);text-align:left;"><th style="padding:6px 8px;">When</th><th style="padding:6px 8px;">Step</th><th style="padding:6px 8px;text-align:right;">Took</th><th style="padding:6px 8px;text-align:right;">Memory</th><th style="padding:6px 8px;text-align:right;">Page size</th></tr></thead>
        <tbody>${body || '<tr><td colspan="5" style="padding:14px;text-align:center;color:var(--text3);">Nothing slow recorded yet.</td></tr>'}</tbody>
      </table>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="try { localStorage.removeItem('${SPEED_LOG_KEY}'); } catch (e) {} closeModal(); notify('Speed log cleared');">Clear</button>
      <button class="btn bf-normal" onclick="closeModal()">Close</button>
    </div>
  </div>`);
}
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && (e.key === 'L' || e.key === 'l')) { e.preventDefault(); openSpeedLog(); }
});
// A save (anything but GET) already on its way to the server with the same
// address and the same data is not sent again: a double click, a second
// Enter or a double-fired handler while it is still saving gets "already
// saving" instead of a second copy (owner, 2026-10-13 - challan 1176 was a
// Stock Out saved twice). The server refuses doubles too (op_locks).
const _apiInFlight = new Set();
async function api(method, path, body) {
  const m = String(method || 'GET').toUpperCase();
  if (m === 'GET') return apiSend(method, path, body);
  const key = m + ' ' + path + ' ' + (body ? JSON.stringify(body) : '');
  if (_apiInFlight.has(key)) {
    const err = new Error('Already saving this - please wait a moment');
    err.duplicate = true;
    throw err;
  }
  _apiInFlight.add(key);
  // A save on a job (any of its buttons - job card, Ready qty, Carton Shipper, Station, delivery): once the screen has
  // the saved job, a new Extra sounds the alarm (owner, 2026-12-28).
  const jm = !/\/(warning-raise|warning-ignore|station-seen)$/.test(String(path)) && String(path).match(/^\/api\/jobs\/(\d+)(\/|$|\?)/), jid = jm ? +jm[1] : 0;
  const before = jid && Array.isArray(jobs) ? jobs.find(x => x && x.id === jid) : null;
  let beforeState = null;   // as it was before the save
  try { beforeState = before && typeof jobAlarmState === 'function' ? jobAlarmState(before) : null; } catch (e) { beforeState = null; }
  try {
    const out = await apiSend(method, path, body);
    if (beforeState) { try { jobAlarmAfterSave(beforeState, jid, before, out); } catch (e) { /* never break a save */ } }
    return out;
  }
  finally { _apiInFlight.delete(key); }
}
async function apiSend(method, path, body) {
  const opts = { method, headers: {'Content-Type':'application/json'}, credentials: 'same-origin' };
  if (/^\/api\/(reports\/daily-production|floor-people)/.test(path) && mgrOpsUnlocked()) opts.headers['X-Manager-Pin'] = stationOperator.pin;
  if (body) opts.body = JSON.stringify(body);
  const _t0 = performance.now();
  const res = await fetch(path, opts);
  const _ms = performance.now() - _t0;
  if (_ms > 1500) speedLog('Server call ' + method + ' ' + String(path).split('?')[0], _ms);
  if (res.status === 401 && currentUser) {
    // Session expired mid-use — drop back to the login screen.
    currentUser = null;
    showLogin('Your session has expired. Please sign in again.');
    throw new Error('Session expired');
  }
  // This login became shared (or the person was taken off it) - ask who is using it.
  if (res.status === 423 && currentUser) {
    showPersonGate();
    throw new Error('Enter your PIN first');
  }
  if (!res.ok) {
    let msg = 'Request failed';
    let data = null;
    try { data = await res.json(); msg = (data && data.error) || msg; } catch {}
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;      // e.g. { needs_reason: true } from the paid-invoice guard
    throw err;
  }
  return res.json();
}
// Like api(), but when the server says a reason is needed (an invoice that
// already has money received against it), asks for one and retries.
// A cancelled prompt throws an Error with .cancelled = true.
async function apiWithReason(method, path, body) {
  try { return await api(method, path, body); }
  catch (e) {
    if (!(e && e.data && e.data.needs_reason)) throw e;
    const reason = await promptDialog({ title: 'Reason for this change', message: e.message, placeholder: 'e.g. rate was entered wrong', confirmText: 'Save with reason' });
    if (reason === null || String(reason).trim().length < 3) {
      const c = new Error('Not changed — a reason is needed for a paid invoice');
      c.cancelled = true;
      throw c;
    }
    const why = String(reason).trim();
    if (method === 'DELETE') return api(method, path + (path.includes('?') ? '&' : '?') + 'reason=' + encodeURIComponent(why));
    return api(method, path, { ...(body || {}), reason: why });
  }
}

