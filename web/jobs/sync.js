// ── Jobs refresh ────────────────────────────────────────────────
// The full list had grown to 3.86 MB / 1.4 s and was re-sent on every load
// and every minute (owner, 2026-10-05: "the app has become very slow");
// Vercel also refuses one response over 4.5 MB. So:
//   - the FIRST load (and a safety reload every 4 hours) fetches the list in
//     pages of 250 jobs;
//   - every load after that asks only for jobs changed since the last one
//     (server-side updated_at) plus the live job numbers, and merges them.
// Anything odd (a job number we don't have, an old server answering with the
// plain list) falls back to the full load. Returns true when jobs changed.
let jobsSyncAt = null;        // server time of the last successful load
let jobsFullSyncAt = 0;       // when the last full (paged) load ran
// Was 30 min, which had every active tab re-download the whole list ~16 times
// a working day. A full load measured 7.2 MB in Nov 2026 (1,336 jobs), so
// that was ~115 MB of raw response per active tab per day (Vercel's Fast
// Origin Transfer chart counts roughly a quarter of the raw size) against a
// 10 GB monthly limit. The changed-only refresh is complete on its own for the
// jobs table: updated_at is set by a database trigger on every UPDATE, and
// the live-id list catches deletes and inserts. What it cannot see is a
// change to a linked inventory item's paper type with no change to the job
// (paper_resolved / paper_is_offcut); that now waits up to 4 hours or a page
// reload instead of 30 minutes.
// Once a day now (owner, 2026-11-27: the app stuck on its opening animation - every open downloaded all ~10 MB of
// jobs; Neon showed 42 GB sent in November): the list is kept in this browser (see jobsCache*), so an open asks only
// for what changed; a full reload that falls due right after an open runs in the background, not before the app shows.
const JOBS_FULL_RELOAD_MS = 24 * 60 * 60 * 1000;
let jobsSyncWho = null;       // who the loaded list belongs to (prices differ by role)

// ── Jobs kept in this browser (owner, 2026-11-27) ──
// IndexedDB 'sa-cache' / 'kv' holds one list: this login + roles' jobs, the server time of its last load and of its
// last full load. Opening the app restores it and asks only for the changes since; anything odd (none, another login,
// older than 7 days, a newer format, the browser refusing) loads everything as before. Cleared on sign-out; saving
// one login's list drops any other's.
const JOBS_CACHE_V = 1, JOBS_CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
let _jobsCacheTried = false, _jobsCacheSaveT = null;
function jobsCacheWho() { return currentUser ? `${currentUser.id || currentUser.email}:${myRoles().join(',')}` : ''; }
function jobsCacheDb() {
  return new Promise((resolve, reject) => {
    try {
      if (!window.indexedDB) return reject(new Error('no IndexedDB'));
      const r = indexedDB.open('sa-cache', 1);
      r.onupgradeneeded = () => { try { r.result.createObjectStore('kv'); } catch (e) { /* already there */ } };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('IndexedDB'));
      r.onblocked = () => reject(new Error('IndexedDB blocked'));
    } catch (e) { reject(e); }
  });
}
// Never let the browser's storage hold the app up: 2.5 s at most.
function jobsCacheTimeout(p) { return Promise.race([p, new Promise(res => setTimeout(() => res(null), 2500))]); }
async function jobsCacheOp(mode, fn) {
  const db = await jobsCacheDb();
  try {
    return await new Promise((resolve) => {
      const tx = db.transaction('kv', mode);
      const out = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(out && 'result' in out ? out.result : true);
      tx.onerror = tx.onabort = () => resolve(null);
    });
  } finally { try { db.close(); } catch (e) { /* closed */ } }
}
async function jobsCacheRestore() {
  if (_jobsCacheTried) return false;
  _jobsCacheTried = true;
  try {
    const who = jobsCacheWho();
    const c = await jobsCacheTimeout(jobsCacheOp('readonly', s => s.get('jobs')));
    if (!c || c.v !== JOBS_CACHE_V || !who || c.who !== who || !Array.isArray(c.jobs) || !c.syncAt) return false;
    if (Date.now() - (c.savedAt || 0) > JOBS_CACHE_MAX_AGE) return false;
    jobs = c.jobs; jobsSyncAt = c.syncAt; jobsFullSyncAt = c.fullAt || 0; jobsSyncWho = who;
    mergeJobsArchive();   // a tab opened during start-up may have brought the old jobs in already
    return true;
  } catch (e) { return false; }
}
function jobsCacheSaveSoon() {
  clearTimeout(_jobsCacheSaveT);
  _jobsCacheSaveT = setTimeout(() => {
    const who = jobsCacheWho();
    if (!who || !jobsSyncAt || !Array.isArray(jobs)) return;
    // Archived jobs loaded for one screen stay out of the saved copy (owner, 2026-12-14): it holds the live list only.
    const val = { v: JOBS_CACHE_V, who, jobs: jobs.filter(j => !j._archived), syncAt: jobsSyncAt, fullAt: jobsFullSyncAt, savedAt: Date.now() };
    jobsCacheOp('readwrite', s => { s.clear(); s.put(val, 'jobs'); }).catch(() => { /* storage refused - next time */ });
  }, 1500);
}
async function jobsCacheClear() {
  clearTimeout(_jobsCacheSaveT);
  try { await jobsCacheTimeout(jobsCacheOp('readwrite', s => s.clear())); } catch (e) { /* nothing kept */ }
}
// The full reload that fell due just after an open: in the background, redrawn when it lands.
function jobsFullReloadLater() {
  setTimeout(async () => {
    try {
      const changed = await fetchJobsSynced(true);
      if (changed && !pollWouldDisrupt()) render();
    } catch (e) { /* the next one */ }
  }, 90 * 1000);
}
async function fetchJobsSynced(forceFull) {
  // A fresh page: the list kept in this browser first - then only the changes since (owner, 2026-11-27).
  let restored = false;
  if (!forceFull && !jobsSyncAt) restored = await jobsCacheRestore();
  const r0 = await fetchJobsSyncedNet(forceFull, restored);
  if (jobsSyncAt) jobsCacheSaveSoon();
  return r0 || restored;
}
async function fetchJobsSyncedNet(forceFull, restored) {
  const who = jobsCacheWho();
  const due = (Date.now() - jobsFullSyncAt) > JOBS_FULL_RELOAD_MS;
  if (restored && due) jobsFullReloadLater();
  const full = forceFull || !jobsSyncAt || who !== jobsSyncWho || (due && !restored);
  jobsSyncWho = who;
  if (!full) {
    const r = await api('GET', '/api/jobs?since=' + encodeURIComponent(jobsSyncAt));
    if (Array.isArray(r)) { jobs = r; jobsSyncAt = null; return true; }          // old server: plain list
    if (r && r.mode === 'delta' && Array.isArray(r.ids) && Array.isArray(r.jobs)) {
      const live = new Set(r.ids);
      const byId = new Map(jobs.map(j => [j.id, j]));
      let changed = false, aged = false;
      // Gone from the live ids = deleted, or aged into the archive. Archived jobs this page loaded on purpose
      // (_archived, see ensureJobsArchive) are never in the ids, so they stay.
      for (const id of [...byId.keys()]) if (!live.has(id) && !byId.get(id)._archived) {
        if ((byId.get(id).stage_index || 0) >= STAGES.length - 1) aged = true;
        byId.delete(id); changed = true;
      }
      // A delivered job just aged out of the list: the archive this page holds is short of it, so the next search asks again.
      if (aged) { jobsArchive = null; _jobsArchiveLoad = null; oldJobsForget(); }
      for (const j of r.jobs) {
        const old = byId.get(j.id);
        if (!old || JSON.stringify(old) !== JSON.stringify(j)) { byId.set(j.id, j); changed = true; }
      }
      for (const id of live) if (!byId.has(id)) return fetchJobsSyncedNet(true);      // missed one - reload all
      jobsSyncAt = r.server_now;
      if (changed) jobs = [...byId.values()].sort((a, b) => a.id - b.id);
      return changed;
    }
  }
  const all = [];
  let after = 0, serverNow = null;
  for (let guard = 0; guard < 200; guard++) {
    const r = await api('GET', `/api/jobs?sync=1&after_id=${after}&limit=250`);
    if (Array.isArray(r)) { jobs = r; jobsSyncAt = null; jobsFullSyncAt = Date.now(); return true; }   // old server
    if (serverNow === null) serverNow = r.server_now;
    all.push(...(r.jobs || []));
    if (r.next_after_id == null) break;
    after = r.next_after_id;
  }
  jobs = oldJobsKept(all);
  mergeJobsArchive();
  oldJobsForget();
  jobsSyncAt = serverNow;
  jobsFullSyncAt = Date.now();
  return true;
}

// ── Archived jobs (owner, 2026-12-14: "if a job's delivered in past 30 days it stays, if older it doesn't load") ──
// The list leaves out delivered jobs untouched for 30 days (server: JOBS_ARCHIVE_DAYS). The Station and the Jobs
// tab's working views never need them. Everything that may - the Delivered / Finalized / All tabs, a search or
// filter, Export, and every other top tab (reports, dashboard, product rates ... add up old jobs) - calls
// jobsArchiveFor(): the first call pages them in (marked _archived), merges them into `jobs` and redraws that screen.
// They stay for this page's life: the changed-only refresh keeps them, a full reload merges them back, and the
// copy kept in this browser leaves them out.
let jobsArchive = null, _jobsArchiveLoad = null, jobsArchiveFailed = false;
function mergeJobsArchive() {
  if (!jobsArchive || !jobsArchive.length) return;
  const have = new Set(jobs.map(j => j.id));
  const add = jobsArchive.filter(j => !have.has(j.id));
  if (add.length) jobs = [...jobs, ...add].sort((a, b) => a.id - b.id);
}
function ensureJobsArchive() {
  if (jobsArchive) return Promise.resolve(false);
  if (!_jobsArchiveLoad) _jobsArchiveLoad = (async () => {
    jobsArchiveFailed = false;
    const all = [];
    let after = 0;
    for (let guard = 0; guard < 200; guard++) {
      const r = await api('GET', `/api/jobs?sync=1&archived=1&after_id=${after}&limit=500`);
      // An older server ignores archived=1 - its list already holds every job.
      if (!r || r.archived !== true || !Array.isArray(r.jobs)) { jobsArchive = []; return false; }
      for (const j of r.jobs) { j._archived = true; all.push(j); }
      if (r.next_after_id == null) break;
      after = r.next_after_id;
    }
    jobsArchive = all;
    mergeJobsArchive();
    return all.length > 0;
  })().catch(e => { _jobsArchiveLoad = null; jobsArchiveFailed = true; console.warn('archived jobs:', e && e.message); return false; });
  return _jobsArchiveLoad;
}
// Runs `redraw` once the archive has arrived (only if it brought jobs); nothing when it's already here. On the Jobs
// tab the list is drawn again either way, so its "still looking" line goes, or says that it failed.
// The Jobs tab itself only needs this for Finalized and Export: its search, Delivered and All use the small index of
// old jobs in jobs-paging.js.
function jobsArchiveFor(redraw) {
  if (jobsArchive) return;
  ensureJobsArchive().then(added => {
    try { if (added) redraw(); else if (mode === 'jobs') renderJobs(); } catch (e) { console.warn(e); }
  });
  if (mode === 'jobs') syncOldJobsNote();
}

// ── Stage logs, fetched when needed (owner, 2026-12-14) ──
// The list carries only each job's newest log entry (last_log); the History window, the job card and its print
// fetch the whole log here. It is put on the job in `jobs`, so the next opening is instant - until the
// changed-only refresh replaces the job, which then fetches it fresh.
const _jobLogLoads = new Map();
function loadJobLog(id) {
  if (!_jobLogLoads.has(id)) {
    _jobLogLoads.set(id, api('GET', `/api/jobs/${id}/log`).then(r => {
      const log = (r && Array.isArray(r.log)) ? r.log : [];
      const j = (jobs || []).find(x => x && x.id === id);
      if (j) j.log = log;
      return log;
    }).finally(() => _jobLogLoads.delete(id)));
  }
  return _jobLogLoads.get(id);
}
// The jobs with their full logs, for a printed card; null (and a message) if they can't be loaded.
async function jobsWithLogs(list) {
  try { return await Promise.all(list.map(async j => (Array.isArray(j.log) ? j : { ...j, log: await loadJobLog(j.id) }))); }
  catch (e) { notify('Could not load the job card to print: ' + e.message); return null; }
}
// The newest log entry: the full log when this page has it (it is newer after a save), else the list's last_log.
function jobLastLog(j) {
  if (j && Array.isArray(j.log)) return j.log.length ? j.log[j.log.length - 1] : null;
  return (j && j.last_log) || null;
}
// opts.fromPoll: the 1-minute background refresh - redraws only if a job or
// a MIL group actually changed. Every other caller redraws as before.
async function loadJobs(opts) {
  try {
    // Fetch jobs and stock groups in parallel — group entity data
    // (client / product / po_qty) drives group-tile rendering and is
    // independent of any single member, so we always want both fresh.
    const groupsBefore = JSON.stringify(typeof stockGroups !== 'undefined' ? stockGroups : null);
    const queueBefore = JSON.stringify(offcutQueue);
    let milChanged = false;
    const [jobsChanged] = await Promise.all([
      fetchJobsSynced(false),
      loadStockGroups(),
      loadOffcutQueue(),
      // The products' Approval / Shade Card ticks follow job card saves (owner, 2026-12-25) - a small list.
      refreshProductChecks(),
      loadMilOpenPos().then(c => { milChanged = c; }),   // "Partial" on MIL jobs
    ]);
    const groupsChanged = JSON.stringify(typeof stockGroups !== 'undefined' ? stockGroups : null) !== groupsBefore;
    const queueChanged = JSON.stringify(offcutQueue) !== queueBefore;   // a job's Issue Offcut Stock button follows it
    syncOffcutQueueBtns();   // the count takes in offcut still to come from the jobs just loaded
    if (!(opts && opts.fromPoll) || jobsChanged || groupsChanged || queueChanged || milChanged) render();
  } catch(e) {
    notify('Error loading jobs: ' + e.message);
  }
}
