// ── Alerts like a phone's (owner, 2026-12-01) ─────────────────────────────────────
// A new notice - a job Ready for the PM's check, a new warning on a job, a job waiting for QA's line clearance - arrives
// as a card sliding in at the top right with a chime; with the app minimised / behind another window, as a Windows /
// phone notification. Only NEW ones: what was already there when the app opened (or seen before, kept per login in
// this browser) stays quiet. QA's are for everyone to know - only QA acts on them, at the Station with the QA PIN.
const NOTI_SEEN_DAYS = 10;
let _notiSeen = null, _notiBaseline = new Set(), _notiAudio = null, _notiQaTimer = null;
function notiStoreKey() { return 'sa_noti_seen:' + ((currentUser && (currentUser.id || currentUser.email)) || 'x'); }
function notiLoadSeen() {
  if (_notiSeen) return _notiSeen;
  _notiSeen = {};
  try { _notiSeen = JSON.parse(localStorage.getItem(notiStoreKey()) || '{}') || {}; } catch (e) { _notiSeen = {}; }
  const cut = Date.now() - NOTI_SEEN_DAYS * 864e5;
  for (const k of Object.keys(_notiSeen)) if (!(_notiSeen[k] > cut)) delete _notiSeen[k];
  return _notiSeen;
}
function notiSaveSeen() { try { localStorage.setItem(notiStoreKey(), JSON.stringify(_notiSeen || {})); } catch (e) { /* private window: alerts may repeat after a reload */ } }
function notiSupported() { return typeof window !== 'undefined' && 'Notification' in window; }
// A soft two-note chime (no sound file); browsers allow sound only after the first tap on the page.
function notiChime() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    _notiAudio = _notiAudio || new AC();
    if (_notiAudio.state === 'suspended') _notiAudio.resume();
    const t0 = _notiAudio.currentTime;
    [[880, 0], [1320, 0.16]].forEach(([f, d]) => {
      const o = _notiAudio.createOscillator(), g = _notiAudio.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.25, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.45);
      o.connect(g).connect(_notiAudio.destination); o.start(t0 + d); o.stop(t0 + d + 0.5);
    });
  } catch (e) { /* no sound - the card still shows */ }
}
// Sound unlocks on a tap (iPhone: only on a touchend / click, and only with a sound played in it) - tried on every tap
// until it is on, not just the first one (owner, 2026-12-02: no chime on the phone).
function notiUnlockSound() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    if (!_notiAudio) _notiAudio = new AC();
    if (_notiAudio.state !== 'running') {
      _notiAudio.resume();
      const b = _notiAudio.createBuffer(1, 1, 22050), s = _notiAudio.createBufferSource();   // a silent blip: iOS needs one
      s.buffer = b; s.connect(_notiAudio.destination); s.start(0);
    }
    if (_notiAudio.state === 'running') ['pointerdown', 'touchend', 'click', 'keydown'].forEach(t => document.removeEventListener(t, notiUnlockSound, true));
    setTimeout(() => { try { renderAlarmSoundChip(); } catch (e) { /* ok */ } }, 300);
  } catch (e) { /* next tap */ }
}
if (typeof document !== 'undefined') ['pointerdown', 'touchend', 'click', 'keydown'].forEach(t => document.addEventListener(t, notiUnlockSound, true));
const _notiActions = new Map();
function notiShow(n) {   // n: { key, kind: 'ready' | 'warn' | 'qa', title, body, act }
  if (notiOff()) return;   // the Station tablets stay quiet
  _notiActions.set(n.key, n.act);
  if (document.hidden && notiSupported() && Notification.permission === 'granted') {
    if (_notiPushOn) { /* this device gets the server's push - no second notification */ }
    else if (_notiReg && _notiReg.showNotification) _notiReg.showNotification(n.title, { body: n.body, tag: n.key, icon: '/icon-192.png', data: { tag: n.key, url: '/?noti=' + encodeURIComponent(n.key) } }).catch(() => {});   // Android: only this way
    else {
      try {
        const sys = new Notification(n.title, { body: n.body, tag: n.key, icon: '/icon-192.png' });
        sys.onclick = () => { try { window.focus(); } catch (e) { /* ok */ } sys.close(); notiAct(n.key); };
      } catch (e) { /* the card below still shows when the app is opened */ }
    }
  } else if (!n.alarm) notiChime();
  if (n.alarm) {   // the alarm, even with the app behind another window
    extraAlarm();
    const p = String(n.key).split(':');
    if (/^(warn|extra)$/.test(p[0])) _alarmHeard.set(p.slice(0, 3).join(':'), Date.now());
  }
  let box = document.getElementById('app-toasts');
  if (!box) { box = document.createElement('div'); box.id = 'app-toasts'; document.body.appendChild(box); }
  const card = document.createElement('div');
  card.className = 'app-toast app-toast-' + (n.alarm ? 'extra' : n.kind);
  card.innerHTML = `<div class="app-toast-ico">${n.kind === 'ready' ? '&#10004;' : n.kind === 'qa' ? '&#9203;' : '&#9888;'}</div>
    <div class="app-toast-txt"><b>${esc(n.title)}</b><span>${esc(n.body)}</span></div><button type="button" class="app-toast-x" title="Close">&times;</button>`;
  card.onclick = ev => { if (ev.target.closest('.app-toast-x')) { card.remove(); return; } card.remove(); notiAct(n.key); };
  box.prepend(card);
  while (box.children.length > 4) box.lastChild.remove();
  setTimeout(() => { card.classList.add('is-out'); setTimeout(() => card.remove(), 400); }, n.alarm ? 60000 : 9000);   // an alarm's card stays a minute
}
// ── The PM's and Super Admin's alarms (owner, 2026-12-28) ──
// Every 8 seconds their app asks the server for alarms a save raised anywhere (the Station, another computer) and
// sounds each new one with its card - not waiting for the job list to refresh or for a push. A screen that was closed
// hears what it missed in the last 30 minutes.
const _alarmHeard = new Map();   // 'warn:ID:rule' / 'extra:ID:n' -> when its alarm sounded here
let _alarmLast = null, _alarmBusy = false;
function alarmLastKey() { return 'sa_alarm_last:' + ((currentUser && (currentUser.id || currentUser.email)) || 'x'); }
async function alarmPoll() {
  if (_alarmBusy || !alarmForMe()) { renderAlarmSoundChip(); return; }
  _alarmBusy = true;
  try {
    if (_alarmLast === null) { const s = parseInt(localStorage.getItem(alarmLastKey()) || '', 10); _alarmLast = s >= 0 ? s : -1; }
    const r = await apiSend('GET', '/api/alarms' + (_alarmLast >= 0 ? '?after=' + _alarmLast : ''));
    if (!r || r.off) return;
    const seen = notiLoadSeen(), now = Date.now();
    const fresh = (r.items || []).filter(x => {
      if (seen['alarm:' + x.key]) return false;   // this screen raised it, or showed it already
      seen['alarm:' + x.key] = now;
      const k3 = String(x.key).split(':').slice(0, 3).join(':');
      if ((_alarmHeard.get(k3) || 0) > now - 120000) return false;   // its card sounded here a moment ago
      seen[k3] = seen[k3] || now;   // no second card when the job list catches up
      return true;
    });
    notiSaveSeen();
    _alarmLast = Math.max(r.last || 0, _alarmLast);
    try { localStorage.setItem(alarmLastKey(), String(_alarmLast)); } catch (e) { /* ok */ }
    const open = x => () => {
      if (String(x.key).startsWith('extra:')) return extraNotiOpen(x.job_id);
      setMode('jobs'); setTimeout(() => goToJobTile(x.job_id), 80);
    };
    const by = x => x.by_name ? ' · by ' + x.by_name : '';
    if (fresh.length > 3) notiShow({ key: 'alarm:many:' + now, kind: 'warn', alarm: true, title: `${fresh.length} alarms - check the jobs`,
      body: fresh.slice(0, 3).map(x => 'E-' + x.job_id + ' ' + x.title).join(', ') + '...', act: open(fresh[0]) });
    else fresh.forEach(x => notiShow({ key: 'alarm:' + x.id, kind: 'warn', alarm: true, title: x.title, body: x.body + by(x), act: open(x) }));
  } catch (e) { /* next look */ }
  finally { _alarmBusy = false; renderAlarmSoundChip(); }
}
// The browser keeps a page silent until it is tapped once (after every reload too): the PM / Super Admin see a
// "Tap to turn on the alarm sound" button until the sound is on - so an alarm is never silent without them knowing.
function renderAlarmSoundChip(force) {
  if (typeof document === 'undefined' || !document.body) return;
  let chip = document.getElementById('alarm-sound-chip');
  const on = _notiAudio && _notiAudio.state === 'running';
  if (!alarmForMe() || (on && !force)) { if (chip) chip.remove(); return; }
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach(t => document.addEventListener(t, notiUnlockSound, true));   // the next tap turns it on
  if (chip) return;
  chip = document.createElement('button'); chip.type = 'button'; chip.id = 'alarm-sound-chip'; chip.className = 'alarm-sound-chip';
  chip.innerHTML = '&#128276; Tap to turn on the alarm sound';
  chip.onclick = () => { notiUnlockSound(); setTimeout(() => { if (_notiAudio && _notiAudio.state === 'running') chip.remove(); }, 300); };
  document.body.appendChild(chip);
}
if (typeof window !== 'undefined') { setInterval(alarmPoll, 8000); setTimeout(alarmPoll, 3000); }
function notiAct(key) { const f = _notiActions.get(key); if (typeof f === 'function') f(); }
// Only the ones not seen: the first look of this page load marks what is already there as seen, quietly.
function notiFeed(kind, items) {   // items: [{ key, title, body, act }]
  const seen = notiLoadSeen(), now = Date.now();
  const first = !_notiBaseline.has(kind);
  _notiBaseline.add(kind);
  const fresh = items.filter(x => !seen[x.key]);
  for (const x of items) seen[x.key] = seen[x.key] || now;
  notiSaveSeen();
  if (first || !fresh.length) return;
  notiReport(fresh.map(x => x.key));   // the server pushes it to the phones / tablets (once, whoever tells first)
  if (fresh.length > 3) {   // many at once: one card
    const t = { ready: 'jobs Ready - PM to bill', warn: 'new warnings', qa: 'jobs waiting for QA line clearance', extra: 'jobs with Extra quantity - PM to check' }[kind];
    notiShow({ key: kind + ':many:' + now, kind, title: `${fresh.length} ${t}`, body: fresh.slice(0, 3).map(x => x.body.split(' · ')[0]).join(', ') + '...', act: fresh[0].act, alarm: fresh.some(x => x.alarm) });
  } else fresh.forEach(x => notiShow({ ...x, kind }));
  renderNotiPermChip();
}
// Everywhere (owner, 2026-12-01: the Station tablets share one login - operators, QA and QC - so every alert shows
// on every screen, the Station included). Only clients never get them.
function notiOff() { return !currentUser || isClient(); }
function notiAtStation() { return typeof mode !== 'undefined' && mode === 'station'; }
// At the Station a tap never leaves the Station screen: it says what it is; QA's opens QA's Pending list.
function notiInfo(title, message) { alertDialog({ title, message }); }
function notiCheckJobs() {
  if (notiOff() || !Array.isArray(jobs) || !jobs.length) return;   // jobs not loaded yet: no quiet first look on an empty list
  notiFeed('ready', readyNotiJobs().map(j => ({ key: 'ready:' + j.id, title: 'Ready to deliver - PM to bill',
    body: `E-${j.id} · ${j.name || ''}${j.client ? ' · ' + j.client : ''}`,
    act: () => { if (notiAtStation()) return notiInfo(`E-${j.id} is Ready to deliver`, `${j.name || ''}${j.client ? ' (' + j.client + ')' : ''} reached Ready to Deliver. The PM bills it in the app.`); setMode('jobs'); setTimeout(() => openEdit(j.id), 60); } })));
  const pmAlarm = alarmForMe();
  notiFeed('warn', warnNotiJobs().flatMap(({ j, w }) => w.map(x => ({ key: 'warn:' + j.id + ':' + x.key, title: x.title,
    body: `E-${j.id} · ${j.name || ''}`, alarm: pmAlarm && ALARM_WARN_RULES.has(x.key),
    act: () => { if (notiAtStation()) return notiInfo(`E-${j.id}: ${x.title}`, `${j.name || ''} - ${x.text || ''}`); setMode('jobs'); setTimeout(() => goToJobTile(j.id), 60); } }))));
  // Extra quantity - for the PM, with the alarm (owner, 2026-12-28). A changed Extra is a new one.
  if (extraNotiForMe()) notiFeed('extra', (jobs || []).map(j => ({ j, m: extraQtyOf(j) })).filter(x => x.m).map(({ j, m }) => ({
    key: extraNotiKey(j, m), title: 'Extra quantity - PM to check',
    body: `E-${j.id} · ${j.name || ''} · Extra ${Math.round(-m.missing).toLocaleString()} UC over paper`, alarm: pmAlarm,
    act: () => extraNotiOpen(j.id) })));
  renderNotiPermChip();
  notiOpenPending();
}
// ── Extra quantity alarm (owner, 2026-12-28) ──
// An entry - Pasting / Ready at the Station, or the job card - that leaves the job with more Ready / delivered than its
// issued sheets can make (the "Extra" chip) sounds a 4-second alarm there, and the PM's app sounds the same with a card.
function extraQtyOf(j) { let m = null; try { m = jobMissingQty(j); } catch (e) { m = null; } return m && m.state === 'extra' ? m : null; }
function extraNotiKey(j, m) { return 'extra:' + j.id + ':' + Math.round(-m.missing); }
function extraNotiForMe() { return !notiAtStation() && typeof seeBtn === 'function' && seeBtn('job_btn_pm_check'); }
// Who hears the alarm besides the screen that saved (owner, 2026-12-28): only the PM and the Super Admin - not the
// Station tablets, not every computer. The others still get the card (with the soft chime).
function alarmForMe() { return !notiOff() && !notiAtStation() && (isProductionManager() || isSuperAdmin()); }
function extraNotiOpen(id) {
  if (notiAtStation()) return notiInfo(`E-${id} has Extra quantity`, 'The PM checks it in the app.');
  setMode('jobs');
  setTimeout(() => { goToJobTile(id); setTimeout(() => openMissingQty(id), 300); }, 80);
}
// The alarm (owner, 2026-12-28: "a little more better", 3 seconds): a clear "beep-beep-beep" - rising, four times in 3
// seconds - soft-edged tones (no clicks), a sine with a quieter octave so it carries on a tablet speaker.
// Waits for the sound to be on (a sleeping AudioContext) so its start is never cut off. No sound file.
let _extraAlarmUntil = 0;
function extraAlarm() {
  try {
    if (Date.now() < _extraAlarmUntil) return;   // one alarm at a time
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    _notiAudio = _notiAudio || new AC();
    const ctx = _notiAudio, len = 3;
    _extraAlarmUntil = Date.now() + len * 1000;
    const play = () => {
      const t0 = ctx.currentTime + 0.05;
      const out = ctx.createGain(); out.gain.value = 0.9; out.connect(ctx.destination);
      const tone = (f, at, dur) => {
        [[f, 0.42, 'sine'], [f * 2, 0.1, 'triangle']].forEach(([fr, vol, type]) => {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = type; o.frequency.value = fr;
          g.gain.setValueAtTime(0.0001, at);
          g.gain.exponentialRampToValueAtTime(vol, at + 0.015);
          g.gain.setValueAtTime(vol, at + dur - 0.04);
          g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
          o.connect(g).connect(out); o.start(at); o.stop(at + dur + 0.02);
        });
      };
      for (let s = 0; s < 4; s++)   // four times, 0.8 s apart: three rising beeps - 3 seconds in all
        [880, 1109, 1319].forEach((f, k) => tone(f, t0 + s * 0.8 + k * 0.2, 0.16));
    };
    if (ctx.state === 'running') play();
    else {
      // Sound not on yet (no tap since the page opened): try, but never play it later - it went off minutes after
      // the alarm, at the next tap (owner, 2026-12-28: "some appear late"). The PM's "Tap to turn on" button shows.
      let gone = false;
      ctx.resume().then(() => { if (!gone) { gone = true; play(); } }).catch(() => { /* no sound - the message still shows */ });
      setTimeout(() => { if (!gone) { gone = true; _extraAlarmUntil = 0; renderAlarmSoundChip(true); } }, 700);
    }
  } catch (e) { /* no sound - the message still shows */ }
}
// After a save on a job (api() calls it for every one), on the screen that saved it (owner, 2026-12-28):
//   - Extra quantity - new, or changed;
//   - an operator entry missing - a stage the job went past with nothing written (a new one);
//   - the job moved on (a stage, the Bill tick, a delivery) with no Ready to Deliver qty written.
// Each sounds the alarm with one message here, and tells the PM (push; the PM's open app spots it itself).
// The warnings that alarm on the PM's screen too (their cards) - every one (owner, 2026-12-28: "sound should play for
// such warning too").
const ALARM_WARN_RULES = new Set(['uc_po', 'neg_waste', 'print_sheets', 'ready_empty', 'ready_uc', 'no_entry', 'deliv_no_ready']);
// The job's warnings by rule -> sig, as its figures show them (Ignored ones left out).
function jobWarnSigs(j) {
  const ign = (j && j.warn_ignored && typeof j.warn_ignored === 'object') ? j.warn_ignored : {};
  const out = {};
  let list = []; try { list = jobWarnDetect(j); } catch (e) { list = []; }
  for (const x of list) if (!(ign[x.key] && String(ign[x.key].sig) === String(x.sig))) out[x.key] = { sig: String(x.sig), title: x.title, text: x.text };
  return out;
}
function jobMissedEntries(j) {
  let w = null; try { w = jobWarnDetect(j).find(x => x.key === 'no_entry'); } catch (e) { w = null; }
  return w ? String(w.sig || '').split(',').filter(Boolean) : [];
}
// What a save is compared with - taken before it.
function jobAlarmState(j) {
  if (!j) return null;
  return { extra: extraQtyOf(j), stage: j.stage_index || 0, pm: typeof isPmChecked === 'function' ? !!isPmChecked(j) : false,
    dels: Array.isArray(j.deliveries) ? j.deliveries.length : 0, missed: jobMissedEntries(j), warns: jobWarnSigs(j) };
}
const _extraAlarmed = new Set();
// The saved job, as soon as it is known (owner, 2026-12-28: "some get it some not .. some appear late" - it was looked
// for 0.6 s after the save, in the job list, which some screens fill only later): the save's own answer when it is
// the job; else the job list, looked at until it has the saved job (up to 10 s).
function jobAlarmAfterSave(b, jid, before, out) {
  const go = after => { try { jobAlarmCheck(b, after); } catch (e) { /* never break a save */ } };
  const row = out && typeof out === 'object' && !Array.isArray(out) && out.id === jid && 'stage_index' in out ? out
    : (out && out.job && out.job.id === jid && 'stage_index' in out.job ? out.job : null);
  const cur = () => (Array.isArray(jobs) ? jobs.find(x => x && x.id === jid) : null);
  if (row) { setTimeout(() => go({ ...(cur() || before || {}), ...row }), 150); return; }
  const t0 = Date.now();
  const look = () => {
    const c = cur();
    if (c && c !== before) return go(c);
    if (Date.now() - t0 < 10000) setTimeout(look, 300);
  };
  setTimeout(look, 300);
}
// Who saved - on the PM's alarm card.
function alarmByName() {
  if (notiAtStation() && typeof stationOperator !== 'undefined' && stationOperator) return String(stationOperator.machine || stationOperator.name || 'Station') + ' (Station)';
  return String((currentUser && (currentUser.name || currentUser.email)) || '');
}
function jobAlarmCheck(b, after) {
  if (!after || after.deleted_at || isProofJob(after)) return;
  const say = [], keys = [], items = [];
  const head = `E-${after.id} · ${after.name || ''}`;
  const once = k => { if (_extraAlarmed.has(k)) return false; _extraAlarmed.add(k); return true; };
  const n = v => Math.round(v).toLocaleString();
  // Extra
  const a = extraQtyOf(after), be = b && b.extra;
  if (a && !(be && Math.round(be.missing) === Math.round(a.missing))) {
    const key = extraNotiKey(after, a);
    if (once(key)) {
      keys.push(key);
      const sh = Math.abs(a.missingSheets);
      say.push(`Extra ${n(-a.missing)} UC over paper: Ready / delivered ${n(a.good)} is more than the issued sheets can make after the recorded wastage (${n(a.expected)}), about ${sh >= 10 ? n(sh) : +sh.toFixed(1)} sheets. Check this entry, the printed sheets and the wastage entries.`);
      items.push({ key, title: 'Extra quantity - PM to check', body: `${head} · Extra ${n(-a.missing)} UC over paper (Ready / delivered ${n(a.good)}, the paper can make ${n(a.expected)})` });
    }
  }
  // An operator entry missing (a new stage on the list)
  const missed = jobMissedEntries(after), was = new Set((b && b.missed) || []);
  // Sorting left empty never sounds (owner, 2026-12-29) - its warning still shows on the job.
  const newMiss = missed.filter(x => !was.has(x) && x !== STAGES[4]);
  if (newMiss.length && once('miss:' + after.id + ':' + missed.join(','))) {
    keys.push('warn:' + after.id + ':no_entry');
    say.push(`No operator entry for ${newMiss.join(', ')}. The job went past it with nothing written.`);
    items.push({ key: 'warn:' + after.id + ':no_entry:' + missed.join(','), title: 'Operator entry missing', body: `${head} · No entry for ${newMiss.join(', ')}` });
  }
  // Moved on with no Ready to Deliver qty
  const moved = b && ((after.stage_index || 0) > b.stage || (typeof isPmChecked === 'function' && isPmChecked(after) && !b.pm)
    || (Array.isArray(after.deliveries) ? after.deliveries.length : 0) > b.dels);
  if (moved && (after.stage_index || 0) >= 6 && !(readyCartonsTotal(after) > 0) && !isShadeOnly(after) && once('noready:' + after.id + ':' + (after.stage_index || 0) + ':' + (isPmChecked(after) ? 1 : 0))) {
    keys.push('warn:' + after.id + ':' + ((totalDeliveredCartons(after) || 0) > 0 ? 'deliv_no_ready' : 'ready_empty'));
    say.push('Ready to Deliver Qty is empty - the job moved on without it. Write the Ready qty on the job card.');
    items.push({ key: 'warn:' + after.id + ':ready_empty:' + (after.stage_index || 0) + (isPmChecked(after) ? ':bill' : ''), title: 'Moved on with no Ready qty', body: `${head} · Ready to Deliver Qty is empty` });
  }
  // Every other warning the save brought (new, or its figures changed): Printed sheets less than job sheets, Wastage
  // in minus, Ready more than printed UC, Printed UC less than PO ... (owner, 2026-12-28).
  const wb = (b && b.warns) || {}, wa = jobWarnSigs(after);
  for (const [rule, x] of Object.entries(wa)) {
    if (rule === 'no_entry' || keys.some(k => k.endsWith(':' + rule))) continue;   // said above
    if (wb[rule] && wb[rule].sig === x.sig) continue;   // there before, the same figures
    if (rule === 'ready_empty' && wb[rule]) continue;
    if (!once('w:' + after.id + ':' + rule + ':' + x.sig)) continue;
    keys.push('warn:' + after.id + ':' + rule);
    say.push(`${x.title}: ${x.text}`);
    items.push({ key: 'warn:' + after.id + ':' + rule + ':' + x.sig, title: x.title, body: `${head} · ${x.text}` });
  }
  if (!say.length) return;
  try {   // no second card here - and this screen's own alarm list skips them
    const seen = notiLoadSeen(), now = Date.now();
    keys.forEach(k => { seen[k] = now; }); items.forEach(x => { seen['alarm:' + x.key] = now; }); notiSaveSeen();
  } catch (e) { /* ok */ }
  // The PM and Super Admin hear it within seconds (their apps ask for new alarms), the phones get the push.
  if (items.length) apiSend('POST', '/api/alarms', { items, by: alarmByName() }).catch(() => { /* the push below still goes */ });
  notiReport(keys);
  extraAlarm();
  alertDialog({ kind: 'warn', title: `Check E-${after.id}`, message: say.join('\n\n') + '\n\nThe PM has been told.' });
}
async function notiCheckQa() {
  if (notiOff()) return;
  let list = [];
  try { list = await api('GET', '/api/qa-waiting/notices'); } catch (e) { return; }
  notiFeed('qa', (list || []).map(x => ({ key: 'qa:' + x.machine + ':' + x.job_id + ':' + x.at, title: 'Waiting for QA line clearance',
    body: `E-${x.job_id} · ${x.job_name || ''} · ${x.machine}`,
    act: () => {
      if (notiAtStation() && typeof stationHasQa === 'function' && stationHasQa()) return stationOpenPending();   // QA signed in: his Pending list
      notiInfo(`E-${x.job_id} is waiting for QA`, `${x.job_name || ''} finished on ${x.machine} (${String(x.at).slice(11, 16)}). QA clears the line at the Station with the QA PIN.`);
    } })));
}
// Once a minute on every screen. The Station screen does not redraw the Jobs figures, so there the jobs are fetched
// here (only the changes since the last look) - never while an operator is filling an entry.
async function notiTick() {
  if (notiOff()) return;
  if (!_notiPushTried) { _notiPushTried = true; notiPushSubscribe(); }
  renderNotiPermChip();
  const calm = !(typeof pollWouldDisrupt === 'function' && pollWouldDisrupt());
  if (notiAtStation() && calm) {
    try { await fetchJobsSynced(false); } catch (e) { /* next minute */ }
    try { notiCheckJobs(); } catch (e) { /* alerts - never break the Station */ }
  } else if (calm && document.visibilityState === 'visible' && typeof lastActivity !== 'undefined' && Date.now() - lastActivity > IDLE_LIMIT_MS) {
    // Nobody has tapped for 5 minutes (a phone just looked at): the job list stops refreshing - the alerts still look.
    try { if (await fetchJobsSynced(false)) notiCheckJobs(); } catch (e) { /* next minute */ }
  }
  await notiCheckQa();
}
// ── Push: alerts on a phone / tablet with the app closed or the screen off (owner, 2026-12-02) ──
let _notiReg = null, _notiPushOn = false, _notiEndpoint = '', _notiPushTried = false;
function notiPushSupported() { return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && notiSupported(); }
function notiIsIos() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function notiStandalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
function notiB64(s) { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); }
async function notiPushSubscribe() {
  if (!notiPushSupported() || Notification.permission !== 'granted' || notiOff()) return false;
  try {
    const reg = _notiReg || await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('no worker')), 8000))]);
    const r = await api('GET', '/api/push/key');
    if (!r || !r.key) return false;   // push keys not set on the server yet
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: notiB64(r.key) });
    await api('POST', '/api/push/subscribe', { sub: sub.toJSON(), ua: navigator.userAgent.slice(0, 200) });
    _notiPushOn = true; _notiEndpoint = sub.endpoint;
    return true;
  } catch (e) { return false; }
}
// Tell the server what this screen just spotted - it checks each one and pushes it to the other devices once.
function notiReport(keys) {
  if (!keys.length || notiOff()) return;
  api('POST', '/api/push/notify', { keys: keys.slice(0, 20), endpoint: _notiEndpoint }).catch(() => { /* the cards still show here */ });
}
// A push's tap, or one arriving while the app is open: open that job / show the card.
function notiOpenTag(tag) {
  tag = String(tag || '');
  if (_notiActions.has(tag)) return notiAct(tag);
  const p = tag.split(':'), id = parseInt(p[p[0] === 'qa' ? 2 : 1], 10);
  if (p[0] === 'qa') {
    if (notiAtStation() && typeof stationHasQa === 'function' && stationHasQa()) return stationOpenPending();
    return notiInfo(`E-${id} is waiting for QA`, `Finished on ${p[1]}. QA clears the line at the Station with the QA PIN.`);
  }
  if (p[0] === 'extra' && Number.isFinite(id)) return extraNotiOpen(id);
  // A design task given / sent back (owner, 2026-12-13): open it on the Design Tasks tab.
  if (p[0] === 'dtask' && Number.isFinite(id) && typeof dtOpenTask === 'function') { setMode('design-tasks'); setTimeout(() => dtOpenTask(id), 300); return; }
  if (!Number.isFinite(id)) { if (!notiAtStation()) setMode('jobs'); return; }
  if (notiAtStation()) return notiInfo(`E-${id}`, 'Open the app on a computer to see this job.');
  setMode('jobs');
  setTimeout(() => (p[0] === 'ready' ? openEdit(id) : goToJobTile(id)), 80);
}
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').then(r => { _notiReg = r; }).catch(() => { /* no push here */ }); });
  navigator.serviceWorker.addEventListener('message', ev => {
    const d = ev.data || {};
    if (d.type === 'sa-open') return notiOpenTag(d.tag);
    if (d.type === 'sa-push' && d.alert && !notiOff()) {
      const a = d.alert, tag = String(a.tag || ''), seen = notiLoadSeen();
      if (seen[tag]) return;   // this screen showed it already
      seen[tag] = Date.now(); notiSaveSeen();
      notiShow({ key: tag, alarm: alarmForMe() && (tag.startsWith('extra:') || (/^warn:\d+:/.test(tag) && ALARM_WARN_RULES.has(tag.split(':')[2]))),
        kind: tag.startsWith('ready') ? 'ready' : tag.startsWith('qa') ? 'qa' : tag.startsWith('extra') && extraNotiForMe() ? 'extra' : 'warn', title: a.title || 'Supreme Art', body: a.body || '', act: () => notiOpenTag(tag) });
    }
  });
}
// Opened from a push (?noti=...): go to that job once the jobs are in.
let _notiOpenOnLoad = (() => { try { return new URLSearchParams(location.search).get('noti') || ''; } catch (e) { return ''; } })();
function notiOpenPending() {
  if (!_notiOpenOnLoad || notiOff() || !Array.isArray(jobs) || !jobs.length) return;
  const t = _notiOpenOnLoad; _notiOpenOnLoad = '';
  try { history.replaceState(null, '', location.pathname); } catch (e) { /* ok */ }
  setTimeout(() => notiOpenTag(t), 300);
}
if (typeof window !== 'undefined' && !_notiQaTimer) { _notiQaTimer = setInterval(notiTick, 60000); setTimeout(notiTick, 5000); }
// The browser asks once - from a tap, as browsers require. A small button at the bottom left of every screen (the
// Station too); on an iPhone not yet on the Home Screen it shows how to add it there (Apple allows alerts only then).
function notiChipHidden() { try { return +(localStorage.getItem('sa_noti_chip_hide') || 0) > Date.now(); } catch (e) { return false; } }
function renderNotiPermChip() {
  if (typeof document === 'undefined' || !document.body) return;
  let chip = document.getElementById('noti-perm-chip');
  const ios = notiIsIos() && !notiStandalone() && !notiSupported();
  const ask = notiSupported() && Notification.permission === 'default';
  const want = currentUser && !isClient() && !notiChipHidden() && (ios || ask) ? (ios ? 'ios' : 'ask') : '';
  if (!want) { if (chip) chip.remove(); return; }
  if (chip && chip.dataset.kind === want) return;
  if (chip) chip.remove();
  chip = document.createElement('div'); chip.id = 'noti-perm-chip'; chip.className = 'noti-perm-chip'; chip.dataset.kind = want;
  chip.innerHTML = `<button type="button" class="npc-go">${want === 'ios' ? 'Get alerts on this iPhone' : 'Turn on alerts'}</button><button type="button" class="npc-x" title="Hide for a week">&times;</button>`;
  chip.querySelector('.npc-x').onclick = () => { try { localStorage.setItem('sa_noti_chip_hide', String(Date.now() + 7 * 864e5)); } catch (e) { /* ok */ } chip.remove(); };
  chip.querySelector('.npc-go').onclick = async () => {
    if (want === 'ios') return alertDialog({ title: 'Alerts on iPhone', message:
      'Apple sends alerts only to the app added to the Home Screen:\n\n1. Tap the Share button (the square with an arrow) - in Chrome it is in the address bar, top right.\n2. Tap "Add to Home Screen" (scroll the list if you do not see it), then Add.\n3. Open Supreme Art from the new icon on your Home Screen and sign in.\n4. Tap "Turn on alerts" there and Allow.\n\n(iPhone with iOS 16.4 or newer.)' });
    try { await Notification.requestPermission(); } catch (e) { /* old browser */ }
    notiUnlockSound(); notiChime();
    if (Notification.permission === 'granted') { const ok = await notiPushSubscribe(); notify(ok ? 'Alerts on - this device gets them even with the app closed' : 'Alerts on while the app is open'); }
    renderNotiPermChip();
  };
  document.body.appendChild(chip);
}
function renderStats() {
  try { updateOffcutIssueBtn(); } catch (e) { /* the button is a shortcut - never break the figures */ }
  try { notiCheckJobs(); } catch (e) { /* alerts - never break the figures */ }
  try { renderShipNoti(); } catch (e) { /* a notice - never break the figures */ }
  try { renderReadyNoti(); } catch (e) { /* a notice - never break the figures */ }
  try { renderWarnNoti(); } catch (e) { /* a notice - never break the figures */ }
  const s = {
    total: jobs.length,
    newJobs: jobs.filter(isNewJob).length,
    ctp: jobs.filter(isCtpQueue).length,
    pending: jobs.filter(j => j.issuance_status === 'pending').length,
    active: jobs.filter(j => jobInView(j, 'active')).length,   // same as the In Progress tab - a partly delivered job past Ready has its own tab (owner, 2026-11-20)
    // Ready to Deliver: normal jobs and MIL jobs apart (owner, 2026-11-16).
    // PM-checked jobs (Ready or Partial Ready) show on their own red line (owner, 2026-11-18).
    // A partly delivered job with Ready cartons still waiting counts too, by what is left (owner, 2026-11-20:
    // MIL E-875 - 900 of its 11,200 Ready cartons not shipped showed on the group tile but not here).
    storage: jobs.filter(j => inReadyTile(j) && !isMilJobRow(j) && !isPmChecked(j)).length,
    storageQty: jobs.filter(j => inReadyTile(j) && !isMilJobRow(j) && !isPmChecked(j)).reduce((a, j) => a + readyLeftCartons(j), 0),
    milStorage: jobs.filter(j => inReadyTile(j) && isMilJobRow(j) && !isPmChecked(j)).length,
    milStorageQty: jobs.filter(j => inReadyTile(j) && isMilJobRow(j) && !isPmChecked(j)).reduce((a, j) => a + readyLeftCartons(j), 0),
    checked: jobs.filter(isPmChecked).length,
    checkedQty: jobs.filter(isPmChecked).reduce((a, j) => a + Math.max(0, earlyReadyTotal(j) - totalDeliveredCartons(j)), 0),
    done: jobs.filter(j => isDone(j) && !isShadePending(j)).length,
    blocked: jobs.filter(isBlocked).length
  };
  // One plain bar (owner, 2026-12-28: "remove coloring from it and make it better and not separated ... a person
  // knows i can click on it"): three parts side by side, every figure a row with a > that filters the jobs below
  // (click again = everything). Partly delivered: normal and MIL apart, with the cartons still to ship (2026-11-25).
  const partialLeft = partialLeftCartons;
  const pd = jobs.filter(j => isPartialDelivery(j) && !isMilJobRow(j) && !isPmChecked(j)), pdMil = jobs.filter(j => isPartialDelivery(j) && isMilJobRow(j) && !isPmChecked(j));
  const row = (on, click, label, value, title, sub) => `<button type="button" class="sbar-row${sub ? ' is-sub' : ''}${on ? ' is-on' : ''}" onclick="${click}" title="${on ? 'Showing only these - click to show everything' : esc(title) + ' - click to show only them'}"><span class="sbar-l">${label}</span><span class="sbar-v">${value}</span><span class="sbar-go" aria-hidden="true">${on ? '&times;' : '&#8250;'}</span></button>`;
  const pick = (k, label, value, title, sub) => row(filterStatCard === k, `toggleStatCard('${k}')`, label, value, title, sub);
  const two = (n, qty) => `${n} · ${qty.toLocaleString()}`;
  const sec = rows => `<div class="sbar-sec">${rows.filter(Boolean).join('')}</div>`;
  const el = document.getElementById('stats-row');
  el.classList.add('sbar');
  el.innerHTML = [
    sec([pick('pending', 'Pending Stock', s.pending, 'Jobs waiting for their stock'),
         pick('active', 'In Progress', s.active, 'Jobs in production')]),
    sec([pick('partial', 'Partial Delivered', two(pd.length, pd.reduce((t, j) => t + partialLeft(j), 0)), 'Partly delivered jobs (cartons still to ship)'),
         pdMil.length ? pick('partial-mil', 'MIL', two(pdMil.length, [...new Set(pdMil.flatMap(milShortPosOf))].reduce((t, x) => t + x.want - x.got, 0)), 'Partly delivered MIL jobs', true) : '']),
    sec([pick('ready', 'Ready to Deliver', two(s.storage, s.storageQty), 'Jobs ready to deliver (not MIL, not in Billing)'),
         s.milStorage ? pick('ready-mil', 'MIL', two(s.milStorage, s.milStorageQty), 'MIL jobs ready to deliver (not in Billing)', true) : '',
         row(filterPmChecked, 'togglePmCheckedFilter()', 'Billing', two(s.checked, s.checkedQty), 'Jobs in Billing (cartons to deliver)', true)]),
  ].join('');   // no Daily Printed UC Qty card (owner, 2026-11-30)
}

function renderTabs() {
  const views = jobsTabsList();
  const tabsWrap = document.getElementById('tabs-wrap');
  const viewsKey = views.map(([v]) => v).join('|');
  // Preserve the existing buttons between renders so the shared selector can
  // visibly travel from its old position to the new one instead of jumping.
  if (tabsWrap.dataset.viewsKey !== viewsKey) {
    tabsWrap.innerHTML = views.map(([v,l])=>`<button class="tab ${view===v?'active':''}" data-view="${v}" onclick="setView('${v}')">${l}</button>`).join('');
    tabsWrap.dataset.viewsKey = viewsKey;
  } else {
    tabsWrap.querySelectorAll(':scope > .tab').forEach(btn => btn.classList.toggle('active', btn.dataset.view === view));
  }
  requestAnimationFrame(() => syncFlowingTabIndicator(tabsWrap));
  const sf = document.getElementById('stage-filter');
  sf.innerHTML = `<option value="">All stages</option>` + STAGES.map(s=>`<option value="${s}" ${filterStage===s?'selected':''}>${s}</option>`).join('');
  const cf = document.getElementById('client-filter');
  // Only the Company Settings names (owner, 2026-11-14); the jobs' own names only if Company Settings did not load.
  const clients = companyTols.length
    ? [...new Set(companyTols.map(c => String(c.company || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    : [...new Set(jobs.map(j=>j.client).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  if (filterClient && !clients.includes(filterClient)) filterClient = clients.find(c => c.toLowerCase() === companyNameOf(filterClient).toLowerCase()) || '';
  const clientsKey = clients.join('\x00') + '\x01' + filterClient;
  if (cf.dataset.ck !== clientsKey) {
    cf.innerHTML = `<option value="">All companies</option>` + clients.map(c=>`<option value="${esc(c)}" ${filterClient===c?'selected':''}>${esc(c)}</option>`).join('');
    cf.dataset.ck = clientsKey;
  }
  const mf = document.getElementById('machine-filter');
  if (mf) {
    const machines = [...new Set(jobsAndOld().map(j => j.machine).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const machinesKey = machines.join('\x00') + '\x01' + filterMachine;
    if (mf.dataset.ck !== machinesKey) {
      mf.innerHTML = `<option value="">All machines</option>` + machines.map(m => `<option value="${esc(m)}" ${filterMachine===m?'selected':''}>${esc(m)}</option>`).join('');
      mf.dataset.ck = machinesKey;
    }
  }
  const gfl = document.getElementById('group-filter');
  if (gfl) {
    const groups = [...new Set(jobsAndOld().filter(j => j && j.stock_group_name).map(j => j.stock_group_name))].sort((a,b)=>a.localeCompare(b));
    const groupsKey = groups.join('\x00') + '\x01' + filterGroup;
    if (gfl.dataset.ck !== groupsKey) {
      gfl.innerHTML = `<option value="">All groups</option>` + groups.map(g => `<option value="${esc(g)}" ${filterGroup===g?'selected':''}>${esc(g)}</option>`).join('');
      gfl.dataset.ck = groupsKey;
    }
  }
}

// Dispatcher — picks the card grid or the dense list, syncs the toggle UI,
// and sets the layout class on #jobs-list. Both renderers share every helper
// (isDone, isPendingIssuance, moveToStage, issueStock, role gating, …).
function renderJobs() {
  syncOldJobsNote();
  const el = document.getElementById('jobs-list');
  el.classList.toggle('jobs-list--cards',   jobsViewMode === 'cards');
  el.classList.toggle('jobs-list--compact', jobsViewMode !== 'cards');
  document.querySelectorAll('#jobs-view-switch .mode-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.jv === jobsViewMode));
  renderNewJobsBulkBar();
  renderShadeCardToggle();
  renderMilFilterToggle();
  renderLowIssueBtn();
  renderOverIssueAlert();
  if (jobsViewMode === 'cards') renderJobsCards();
  else renderJobsCompact();
}

// Shade Cards toggle button in the Jobs toolbar. Idle = pink outline;
// active = filled. Label picks up the count so PM sees at a glance how
// many shade-card jobs are in the system. Mirrors renderInvPendingToggle.
function renderShadeCardToggle() {
  const btn = document.getElementById('shade-card-toggle');
  if (!btn) return;
  const count = jobsAndOld().filter(j => j && j.is_shade_card).length;
  const label = document.getElementById('shade-card-toggle-label');
  if (label) label.textContent = count ? `Shade Cards (${count})` : 'Shade Cards';
  btn.classList.toggle('is-on', filterShadeCard === 'only');
}

// MIL filter half: on = filled, with how many MIL products there are.
function renderMilFilterToggle() {
  const btn = document.getElementById('mil-filter-toggle');
  if (!btn) return;
  const n = new Set((jobs || []).filter(j => j && !j.deleted_at && j.stock_group_name).map(j => j.stock_group_name)).size;
  const c = document.getElementById('mil-filter-n');
  if (c) c.textContent = n ? String(n) : '';
  btn.classList.toggle('is-on', !!filterMil);
}
function toggleMilFilter() { filterMil = !filterMil; renderJobs(); }
function renderLowIssueBtn() {
  const btn = document.getElementById('low-issue-btn');
  if (!btn) return;
  const n = (jobs || []).filter(j => j && !j.deleted_at && lowIssueActive(j)).length;
  if (!n && filterLowIssue) filterLowIssue = false;
  btn.style.display = n ? '' : 'none';
  const c = document.getElementById('low-issue-n'); if (c) c.textContent = n || '';
  btn.classList.toggle('is-on', !!filterLowIssue);
}
function toggleLowIssueFilter() {
  filterLowIssue = !filterLowIssue;
  if (filterLowIssue) filterOverIssue = false;
  if (filterLowIssue && view !== 'all') setView('all'); else renderJobs();
}
function playActionToggle(btn) {
  if (!btn) return;
  btn.classList.remove('toggle-motion-click');
  void btn.offsetWidth;
  btn.classList.add('toggle-motion-click');
  setTimeout(() => {
    btn.classList.remove('toggle-motion-click');
  }, 520);
}

// Batch-print action bar for the New Jobs tab and the CTP tab. Populates a
// container that sits directly above the jobs list. Shows "Select All" /
// "Clear" plus a primary "Print Selected (N)" button. Hidden entirely on
// any other tab or when the user can't print. Kept lightweight — buttons
// re-read state each render, no separate DOM subscription.
function renderNewJobsBulkBar() {
  const bar = document.getElementById('new-jobs-bulk');
  if (!bar) return;
  // Bulk Process to CTP (New Jobs only) for whoever may process jobs forward.
  const canBulkCtp = view === 'new' && canStageForward();
  const canPrint = canPrintJobCard();
  if ((view !== 'new' && view !== 'ctp') || (!canPrint && !canBulkCtp)) {
    bar.style.display = 'none';
    bar.innerHTML = '';
    return;
  }
  const filtered = sortJobsForView(getFiltered()).filter(view === 'ctp' ? isCtpQueue : isNewJob);
  const visibleIds = new Set(filtered.map(j => j.id));
  // Prune any selections that are no longer visible after a filter change.
  for (const id of [...selectedNewJobIds]) if (!visibleIds.has(id)) selectedNewJobIds.delete(id);
  const n = selectedNewJobIds.size;
  const total = filtered.length;
  const allSelected = total > 0 && n === total;
  bar.style.display = '';
  bar.innerHTML = `
    <div class="njb-inner">
      <span class="njb-count">${n} selected${total ? ` of ${total}` : ''}</span>
      <button class="btn btn-sm" onclick="${allSelected ? 'clearNewJobSelection()' : 'selectAllNewJobs()'}" ${total ? '' : 'disabled'}>${allSelected ? 'Clear' : 'Select All'}</button>
      ${canPrint ? `<button class="btn btn-sm btn-primary" onclick="printSelectedJobs()" ${n ? '' : 'disabled'} title="Print every ticked job card in one dialog">Print Selected${n ? ' ('+n+')' : ''}</button>` : ''}
      ${canBulkCtp ? `<button class="btn btn-sm bf-next" style="font-weight:700;" onclick="processSelectedToCtp()" ${n ? '' : 'disabled'} title="Move every ticked job into the CTP queue">Process Selected to CTP${n ? ' ('+n+')' : ''}</button>` : ''}
    </div>`;
}

