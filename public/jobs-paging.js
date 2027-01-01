// ── Jobs list in pages (owner, 2026-12-22) ───────────────────────────────────────────────────────────────────────
// The Jobs tab shows one page of jobs at a time, with Previous / Next and a page picker under the list. Jobs delivered
// over 30 days ago ("old jobs") are not downloaded for it: the page loads a small index of them (GET /api/jobs?archived=1
// &index=1 - one short line a job, with what the search, filters, tabs and order read), and the full jobs of a page only
// when that page is shown (?ids=...). A row from the index is marked _slim; once loaded in full, the job sits in `jobs`
// like any other old job (_archived). Reports, the Dashboard and Export still load every old job: ensureJobsArchive.
// Uses the page's helpers and the filters of index.html (jobPassesFilters, jobInView, getFiltered, renderJobs...).
'use strict';

const JOBS_PER_PAGE = 25;
let oldJobs = null, _oldJobsLoad = null, oldJobsFailed = false, oldJobsStale = false;   // the index
let jobsOldestFirst = false;
const jobsPage = { n: 1, pages: 1, key: '', items: [] };
const _oldFull = { ids: new Set(), failed: false };               // full jobs on their way

// ── the index of old jobs ──
function oldJobsReady() { return !!(jobsArchive || oldJobs); }
function oldJobRow(id) { return oldJobs ? oldJobs.find(j => j.id === id) || null : null; }
// Something aged into the archive, or everything was reloaded: ask again. The index at hand stays in use until the new
// one is here, so the list and the page on screen don't jump.
function oldJobsForget() {
  _oldJobsLoad = null;
  if (oldJobs) { oldJobsStale = true; oldJobsFor(() => { if (mode === 'jobs' && !pollWouldDisrupt()) renderJobs(); }); }
}
// A full reload of the live jobs keeps the full old jobs already here.
function oldJobsKept(all) {
  const live = new Set(all.map(j => j.id)), kept = jobs.filter(j => j._archived && !live.has(j.id));
  return kept.length ? [...all, ...kept].sort((a, b) => a.id - b.id) : all;
}
// An index line in the shape the filters read.
function oldJobFromLine(x) {
  const stages = Array(STAGES.length).fill(null).map(() => ({}));
  stages[STAGES.length - 1] = x.end || {};
  return { ...x, _slim: true, stages, deliveries: x.sent || [{ cartons: x.got || 0 }, ...(x.batches || []).map(b => ({ batch_no: b }))],
    particulars: { secondary_paper: x.p2, third_paper: x.p3, delivered_cartons_qty: { quantity: String(x.ready || '') } } };
}
function ensureOldJobs() {
  if (oldJobsReady() && (jobsArchive || !oldJobsStale)) return Promise.resolve(true);
  if (!_oldJobsLoad) {
    oldJobsFailed = false;
    const mine = _oldJobsLoad = (async () => {
      const r = await api('GET', '/api/jobs?archived=1&index=1');
      if (!r || r.mode !== 'index' || !Array.isArray(r.jobs)) throw new Error('no index');
      if (_oldJobsLoad !== mine) return true;
      oldJobs = r.jobs.map(oldJobFromLine);
      oldJobsStale = false;
      const ids = new Set(oldJobs.map(j => j.id));
      if (!jobsArchive) jobs = jobs.filter(j => !j._archived || ids.has(j.id));   // deleted since
      return true;
    })().catch(e => { _oldJobsLoad = null; oldJobsFailed = true; console.warn('old jobs:', e && e.message); return false; });
  }
  return _oldJobsLoad;
}
// Runs `redraw` once the index is here. If it can't be loaded the list is drawn again, to say so.
function oldJobsFor(redraw) {
  if (oldJobsReady() && (jobsArchive || !oldJobsStale)) return;
  ensureOldJobs().then(ok => { try { if (ok) { if (mode === 'jobs') renderTabs(); redraw(); } else if (mode === 'jobs') renderJobs(); } catch (e) { console.warn(e); } });
  syncOldJobsNote();
}
// The list can hold old jobs, and they are not here yet.
function oldJobsWanted() {
  return !oldJobsReady() && (jobsSearchActive() || !!filterShadeCard || view === 'done' || view === 'all');
}
function syncOldJobsNote() {
  const el = document.getElementById('jobs-archive-note');
  if (!el) return;
  const failed = _oldFull.failed || (oldJobsWanted() && oldJobsFailed);
  const waiting = oldJobsWanted() && !!_oldJobsLoad;
  el.style.display = failed || waiting ? '' : 'none';
  el.innerHTML = failed
    ? 'Older delivered jobs could not be loaded, so some may be missing here. <button type="button" class="btn btn-sm" onclick="oldJobsRetry()">Try again</button>'
    : waiting ? 'Still looking through older delivered jobs…' : '';
}
function oldJobsRetry() {
  _oldFull.failed = false;
  oldJobsFor(renderJobs);
  renderJobs();
}
function oldJobInView(j, v) {
  if (v === 'partial') return isPartialDelivery(j);
  if (v === 'done') return !isShadePending(j);
  return v === 'all';
}
// Every job the Jobs tab knows of: the loaded ones, and the index lines of the rest.
function jobsAndOld() {
  if (jobsArchive || !oldJobs) return jobs;
  const have = new Set(jobs.map(j => j.id));
  return jobs.concat(oldJobs.filter(j => !have.has(j.id))).sort((a, b) => a.id - b.id);   // by number, as `jobs` is
}
function jobsListRows() {
  if (jobsJobFocus || jobsMilFocus) return getFiltered();
  return jobsAndOld().filter(j => jobPassesFilters(j) && jobInView(j, view));
}

// ── order ──
function setJobsOldestFirst(on) { jobsOldestFirst = !!on; renderJobs(); }
// The job number typed in the search box (52, E-52, e 52), or 0.
function jobNumberTyped() { const m = /^e?[-\s]?(\d{1,7})$/i.exec(String(filterText || '').trim()); return m ? +m[1] : 0; }
// `list` comes newest first. A job number typed in the search box puts that very job on top.
function jobsListOrder(list) {
  const out = jobsOldestFirst ? list.slice().reverse() : list;
  const n = jobNumberTyped(), i = n ? out.findIndex(j => j.id === n) : -1;
  return i > 0 ? [out[i], ...out.slice(0, i), ...out.slice(i + 1)] : out;
}

// ── pages ──
function jobsPageKey() {
  return JSON.stringify([view, filterText, filterPaper, filterPO, filterCode, filterBatch, filterClient, filterMachine, filterGroup, filterStage,
    filterDateRange, filterDateFrom, filterDateTo, filterShadeCard, filterMil, filterPmChecked, filterStatCard, filterLowIssue, filterOverIssue,
    jobsMilFocus, jobsJobFocus, jobsOldestFirst]);
}
// One page of the list. A MIL group is one card however many of its jobs match, so it counts once.
function jobsListDraw(el, head, rows, tileAt) {
  const key = jobsPageKey();
  if (key !== jobsPage.key) { jobsPage.key = key; jobsPage.n = 1; }   // another tab, search or filter starts at page 1
  const seen = new Set();
  const items = jobsPage.items = rows.filter(j => !j.stock_group_name || (!seen.has(j.stock_group_name) && seen.add(j.stock_group_name)));
  jobsPage.pages = Math.max(1, Math.ceil(items.length / JOBS_PER_PAGE));
  jobsPage.n = Math.min(Math.max(1, jobsPage.n), jobsPage.pages);
  const from = (jobsPage.n - 1) * JOBS_PER_PAGE, page = items.slice(from, from + JOBS_PER_PAGE);
  oldJobsLoadFull(page);
  if (!page.some(j => j._slim)) oldJobsLoadFull(items.slice(from + JOBS_PER_PAGE, from + 2 * JOBS_PER_PAGE), true);   // the next page is ready before it is asked for
  el.innerHTML = head + page.map(tileAt).join('');
  jobsPagerDraw(from, page.length, items.length);
}
function jobsPagerDraw(from, shown, total) {
  const el = document.getElementById('jobs-pager');
  if (!el) return;
  const { pages } = jobsPage;
  el.style.display = pages > 1 ? '' : 'none';
  if (pages < 2) { el.innerHTML = ''; return; }
  el.innerHTML = pagerHtml(jobsPage, from, shown, total, 'jobsGoPage');
}
// The Previous / Page / Next line, also under the Products list (products-paging.js). `go`: the function that turns the page.
function pagerHtml({ n, pages }, from, shown, total, go) {
  return `<span class="ui-pager-count">${from + 1}–${from + shown} of ${total.toLocaleString()}</span>
    <button type="button" class="btn" onclick="${go}(${n - 1})"${n > 1 ? '' : ' disabled'}>Previous</button>
    <label>Page <select onchange="${go}(+this.value)">${Array.from({ length: pages }, (_, i) => `<option${i + 1 === n ? ' selected' : ''}>${i + 1}</option>`).join('')}</select> of ${pages}</label>
    <button type="button" class="btn" onclick="${go}(${n + 1})"${n < pages ? '' : ' disabled'}>Next</button>`;
}
function jobsPagerHide() { jobsPage.items = []; jobsPage.pages = 1; const el = document.getElementById('jobs-pager'); if (el) { el.style.display = 'none'; el.innerHTML = ''; } }
function jobsGoPage(n) {
  jobsPage.n = n;
  renderJobs();
  const list = document.getElementById('jobs-list');
  const bar = document.querySelector('.topbar');   // it stays at the top, over the list
  if (fitBox) pageScrollTo(0);   // the list scrolls in its own box (fit-screen.js)
  else if (list) window.scrollTo(0, list.getBoundingClientRect().top + window.scrollY - (bar ? bar.offsetHeight : 0) - 12);
}
// A jump to a job on another page: turn to it.
function jobsListEnsureTile(jobId) {
  if (mode !== 'jobs' || document.getElementById('cv-tile-' + jobId)) return;
  const j = jobsAndOld().find(x => x.id === jobId);
  const i = j ? jobsPage.items.findIndex(x => x.id === jobId || (j.stock_group_name && x.stock_group_name === j.stock_group_name)) : -1;
  if (i < 0) return;
  jobsPage.n = Math.floor(i / JOBS_PER_PAGE) + 1;
  renderJobs();
}

// ── full old jobs, by number ──
async function oldJobsFetch(ids) {
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200), r = await api('GET', '/api/jobs?ids=' + part.join(','));
    if (!r || r.mode !== 'ids') throw new Error('no jobs');
    const now = new Set(jobs.map(j => j.id)), got = new Set(r.jobs.map(j => j.id));
    const add = r.jobs.filter(j => !now.has(j.id));
    for (const j of add) j._archived = true;
    if (add.length) jobs = [...jobs, ...add].sort((a, b) => a.id - b.id);
    if (oldJobs) oldJobs = oldJobs.filter(j => got.has(j.id) || !part.includes(j.id));   // asked for and gone: deleted since
  }
}
// Screens that look back at a product's earlier job cards (Duplicate, a new card's autofill, CTP's check against the
// product, the delivery box's PO list) first bring in the old ones they need. `pick` gets the index lines not loaded yet
// and returns those wanted. False: they could not be loaded.
async function oldJobsBring(pick) {
  if (jobsArchive) return true;
  if (!(await ensureOldJobs())) return false;
  if (jobsArchive || !oldJobs) return true;
  const have = new Set(jobs.map(j => j.id)), ids = pick(oldJobs.filter(j => !have.has(j.id))).map(j => j.id);
  try { if (ids.length) await oldJobsFetch(ids); return true; } catch (e) { console.warn('old jobs:', e && e.message); return false; }
}
// All old cards of one product: its latest card, its plates and colours, and how many jobs it had come from them.
function oldOfProduct(key) {
  const have = new Set(jobs.map(j => j.id));
  return rows => (key ? rows.filter(j => !have.has(j.id) && productOfName(j.name).key === key) : []);
}
function oldJobsBringProduct(key) { return key && oldProductMissing(key) ? oldJobsBring(oldOfProduct(key)) : Promise.resolve(true); }
// Has the product old cards that are not loaded yet (or is that not known yet)?
function oldProductMissing(key) { return !!key && !jobsArchive && (!oldJobs || oldOfProduct(key)(oldJobs).length > 0); }
// true: the product's old cards are on their way, and `then` runs once they are here. false: nothing to wait for.
function oldProductWait(name, then, sorry) {
  const key = productOfName(name).key;
  if (!oldProductMissing(key)) return false;
  oldJobsBringProduct(key).then(ok => { if (ok) then(); else notify("Could not load this product's older job cards. " + sorry); });
  return true;
}
// The index comes in by itself a moment after the page opens, so a search, a MIL group and Duplicate need not wait.
function oldJobsPreload() {
  setTimeout(async () => {
    if (isOperator()) return;   // a Station on its own has the open jobs only
    // Old jobs still owed something (cartons, or a shade card) are not finished: they count everywhere, so they come in full.
    if (await ensureOldJobs() && await oldJobsBring(rows => rows.filter(isPartialDelivery)) && mode === 'jobs') { renderStats(); if (!pollWouldDisrupt()) renderJobs(); }
  }, 1500);
}

// ── the full old jobs of the page on screen ──
function oldJobLoadingHtml(j) {
  return `<div id="cv-tile-${j.id}" class="job-card" aria-busy="true"><div><b>#${j.id}</b> &middot; Delivered</div>
    <div><b>${esc(j.name || '')}</b></div><div class="ui-note">${esc(j.client || '')} · ${_oldFull.failed ? 'not loaded' : 'Loading…'}</div></div>`;
}
// Loads what the page is short of: its old jobs, the other old jobs of their MIL groups, and the jobs they are linked to.
async function oldJobsLoadFull(page, ahead) {
  if (_oldFull.failed || jobsArchive || !oldJobs) return;
  const have = new Set(jobs.map(j => j.id)), need = new Set();
  const groups = new Set(page.map(j => j.stock_group_name).filter(Boolean)), linked = new Set(page.map(j => j.linked_job_id).filter(Boolean));
  for (const j of page) if (j._slim) need.add(j.id);
  for (const j of oldJobs) if (!have.has(j.id) && (linked.has(j.id) || (j.stock_group_name && groups.has(j.stock_group_name)))) need.add(j.id);
  const ids = [...need].filter(id => !_oldFull.ids.has(id)).slice(0, 200);
  if (!ids.length) return;
  ids.forEach(id => _oldFull.ids.add(id));
  try { await oldJobsFetch(ids); } catch (e) { _oldFull.failed = true; console.warn('old jobs:', e && e.message); }
  ids.forEach(id => _oldFull.ids.delete(id));
  if (ahead && _oldFull.failed) _oldFull.failed = false;   // nobody asked for that page yet: opening it tries again
  else if (mode === 'jobs' && (!ahead || jobsPage.items.slice((jobsPage.n - 1) * JOBS_PER_PAGE, jobsPage.n * JOBS_PER_PAGE).some(j => ids.includes(j.id)))) renderJobs();
}
