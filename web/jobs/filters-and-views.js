// ── Filtering ─────────────────────────────────────────────────
// A job row can be deleted; its audit trail cannot. So when a search for a
// job NUMBER comes back empty, the app can still say what became of that
// number instead of the flat "no jobs match", which reads as "the app lost
// it". Job numbers come from a Postgres sequence that never goes backwards,
// so there are two very different explanations for a gap and they should not
// look the same to whoever is doing an audit.
function describeJobTrace(id, rows) {
  const at = (r) => fmtDMYT12(r.created_at);
  const who = (r) => userLabel(r.user_email) || 'unknown';
  const find = (a) => (rows || []).find(r => r.action === a);
  const created   = find('job.create');
  const archived  = find('job.delete');
  const restored  = find('job.restore');
  const purged    = find('job.purge');
  const autoPurge = find('job.auto_purge');
  const line = (t) => `<div style="margin-top:4px;">${t}</div>`;
  if (!rows || !rows.length) {
    return `<div style="margin-top:10px;color:var(--text2);font-size:13px;line-height:1.5;">
      <b style="color:#A32D2D;">No job card E-${id} was ever saved.</b>
      ${line('Nothing was recorded against this number - not a creation, not a deletion. Job numbers come from a counter that never goes backwards, so a job card that failed or was cancelled while saving spends its number without leaving a job behind, the way a receipt book skips a spoiled page.')}
    </div>`;
  }
  let out = `<div style="margin-top:10px;color:var(--text2);font-size:13px;line-height:1.5;text-align:left;display:inline-block;">`;
  out += `<b style="color:var(--text);">What happened to E-${id}</b>`;
  if (created)   out += line(`Created ${at(created)} by ${esc(who(created))}.`);
  else           out += line('No creation was recorded, but there is other activity against this number - the audit log may predate it.');
  if (restored)  out += line(`Restored from the Archive ${at(restored)} by ${esc(who(restored))}.`);
  if (archived)  out += line(`Moved to the Archive ${at(archived)} by ${esc(who(archived))}.`);
  if (purged)    out += line(`<b style="color:#A32D2D;">Permanently deleted ${at(purged)} by ${esc(who(purged))}.</b>`);
  if (autoPurge) out += line(`<b style="color:#A32D2D;">Auto-purged ${at(autoPurge)}</b> - archived rows are destroyed after 30 days.`);
  if (!purged && !autoPurge && archived) {
    // The likeliest case for any job archived before 23/09/2026: the 30-day
    // auto-purge destroyed it and wrote nothing down (fixed since - see
    // purgeExpiredTrash). The archive date is the tell.
    const days = Math.floor((Date.now() - new Date(archived.created_at).getTime()) / 86400000);
    out += line(days >= 30
      ? `No purge was recorded, but it was archived ${days} days ago and archived rows are destroyed after 30. Until 23/09/2026 that automatic deletion was not written down, so this is almost certainly what happened to it.`
      : 'No purge was recorded and it is less than 30 days old, so it should still be in the Archive. If it is not there, the row is gone without a record - worth flagging.');
  }
  if (!purged && !autoPurge && !archived) {
    out += line('It is not in the Archive either. Try Refresh; if it still does not appear, the row is gone without a purge being recorded.');
  }
  out += `<div style="margin-top:6px;">Full trail: Users tab &rarr; Activity Log &rarr; search ${id}.</div>`;
  return out + '</div>';
}
// Fills in the explanation under an empty job search, without blocking the
// render. Only fires for a search that is plainly a job number.
async function explainMissingJob() {
  const el = document.getElementById('job-missing-trace');
  if (!el) return;
  const m = /^e?[-\s]?(\d{1,7})$/.exec(String(filterText || '').trim().toLowerCase());
  if (!m) return;
  const id = parseInt(m[1], 10);
  if (jobs.some(j => j && j.id === id)) return;   // it exists; some other filter hid it
  if (!oldJobsReady() || oldJobRow(id)) return;   // it may be an old delivered job that is still loading
  try {
    const rows = await api('GET', `/api/audit?entity_type=job&entity_id=${id}&limit=200`);
    if (document.getElementById('job-missing-trace') === el) el.innerHTML = describeJobTrace(id, rows);
  } catch (e) { /* leave the plain message - never break the list on this */ }
}

// ── Search matching, used by every search box and picker ──────────────────
// Spaces, case and the order of a size don't matter (owner, 2026-10-13):
// "refixa10mg" finds "Refixa 10 mg", and "16x25", "25x16", "25 X 16" all
// find a 16x25 paper. Several words typed are each looked for, in any order
// ("board 230 16x25"). searchMatch(text, typed) -> true / false.
// Who made a stock row: a Station entry carries the operator's name
// (actor_name - everyone at the Station shares one login); otherwise the
// login's email (owner, 2026-10-14).
function txByName(t) { return (t && (t.actor_name || userLabel(t.user_email))) || ''; }
function txByTitle(t) { return t && t.actor_name ? 'At the Station' + (t.user_email ? ' - signed in as ' + t.user_email : '') : ((t && t.user_email) || ''); }
function searchKey(s) {
  return String(s ?? '').toLowerCase()
    .replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1x')   // "16 X 25" / "16×25" -> "16x25"
    .replace(/\s+/g, '');
}
const _searchHayCache = new Map();
function searchHayKey(text) {
  const s = String(text ?? '');
  let k = _searchHayCache.get(s);
  if (k !== undefined) return k;
  // Each size is also kept the other way round, so 25x16 finds 16x25.
  const turned = [];
  s.toLowerCase().replace(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/g, (m, a, b) => { turned.push(b + 'x' + a); return m; });
  k = searchKey(s) + (turned.length ? '|' + turned.join('|') : '');
  if (_searchHayCache.size > 20000) _searchHayCache.clear();
  _searchHayCache.set(s, k);
  return k;
}
function searchMatch(text, typed) {
  const q = String(typed ?? '').trim();
  if (!q) return true;
  const hay = searchHayKey(text);
  if (hay.includes(searchKey(q))) return true;
  const words = q.split(/\s+/).map(searchKey).filter(Boolean);
  return words.length > 1 && words.every(w => hay.includes(w));
}

// True when either search box has something in it. A search is a request for
// specific jobs, so the MIL group collapsing steps aside for it (see
// renderJobsCompact / renderJobsCards); the tabs don't - matches in other
// tabs are offered by searchElsewhereHtml().
function jobsSearchActive() {
  return !!String(filterText || '').trim() || !!String(filterPO || '').trim() || !!String(filterCode || '').trim() || !!String(filterBatch || '').trim() || !!String(filterPaper || '').trim();
}
// Search / PO / company / stage / machine / group / date filters - everything
// except which tab the job sits in.
function jobPassesFilters(j) {
  if (j._slim && (filterPmChecked || filterStatCard || filterLowIssue || filterOverIssue)) return false;   // never true of an old job
  const t = String(filterText || '').trim().toLowerCase();
  // "E-350", "e350" and "350" all mean job 350 - that's how the id is shown
  // everywhere in the app, so the search box has to accept it written that way.
  const idNeedle = t.replace(/^e[-\s]?/, '');
  if (t) {
    const id     = String(j.id);
    if (!searchMatch(`${j.name || ''} ${j.client || ''}`, t) && id !== idNeedle && !id.includes(idNeedle)) return false;
  }
  // Paper box, its own (owner, 2026-12-18): type / size / gsm / brand of any paper on the job, or the cutting /
  // offcut size (primary, secondary, third). Every word has to match.
  if (String(filterPaper || '').trim()) {
    const paperOf = ref => {
      if (!ref || !ref.inventory_item_id || typeof inventoryAll === 'undefined') return '';
      const it = inventoryAll.find(x => x && x.id === Number(ref.inventory_item_id));
      return it ? [it.paper_type, it.size, it.gsm, it.brand].filter(Boolean).join(' ') : '';
    };
    const p = j.particulars || {};
    const hay = [paperOf(j), paperOf(p.secondary_paper), paperOf(p.third_paper),
      j.cut_size, j.offcut_size, (p.secondary_paper || {}).cut_size, (p.secondary_paper || {}).offcut_size,
      (p.third_paper || {}).cut_size, (p.third_paper || {}).offcut_size].filter(Boolean).join(' ');
    if (!searchMatch(hay, filterPaper)) return false;
  }
  if (filterStage && (j.stage_index||0) !== STAGES.indexOf(filterStage)) return false;
  if (filterClient && companyNameOf(j.client).toLowerCase() !== filterClient.toLowerCase()) return false;   // by Company Settings name
  if (filterPO) {
    if (!searchMatch(j.ref, filterPO)) return false;
  }
  // Item Code: part of the job card's Code; spaces ignored on both sides.
  if (String(filterCode || '').trim() && !searchMatch(j.jobcode, filterCode)) return false;
  // Batch No.: the job card's, or any of its deliveries'.
  if (String(filterBatch || '').trim()) {
    const batches = [j.bno, ...(Array.isArray(j.deliveries) ? j.deliveries.map(d => d && d.batch_no) : [])].filter(Boolean).join(' ');
    if (!searchMatch(batches, filterBatch)) return false;
  }
  if (filterShadeCard === 'only' && !j.is_shade_card) return false;
  if (filterShadeCard === 'hide' &&  j.is_shade_card) return false;
  if (filterMil && !(j.stock_group_name || j.group_job_id)) return false;
  if (filterPmChecked && !isPmChecked(j)) return false;
  if (filterStatCard && !statCardPass(j, filterStatCard)) return false;
  if (filterLowIssue && !lowIssueActive(j)) return false;
  if (filterOverIssue && !hasOverIssuePending(j)) return false;
  if (filterMachine && j.machine !== filterMachine) return false;
  if (filterGroup && j.stock_group_name !== filterGroup) return false;
  if (!inDateRange(j)) return false;
  return true;
}
// Which jobs a tab holds. A search no longer reaches across tabs (owner,
// 2026-10-01): the open tab shows only its own matches, and matches in
// other tabs are offered as "go to" buttons above the list instead - see
// searchElsewhereHtml().
function jobInView(j, view) {
  if (j._slim) return oldJobInView(j, view);
  if (view === 'new')     return isNewJob(j) && !isInDesign(j);
  if (view === 'design')  return isInDesign(j);
  if (view === 'ctp')     return isCtpQueue(j) && !isInDesign(j);
  // Only TRUE-pending (never issued) lives in the Pending Stock tab.
  // Partial-issued jobs are already in production with real sheets in
  // hand, so they belong in Active with a "Requires More Stock" badge.
  if (view === 'pending') return j.issuance_status === 'pending';
  // Partial-delivery jobs at Ready to Deliver (6) or later move to
  // their own tab; a partial-delivered job still at Pasting (5) or
  // earlier stays in Active alongside the rest of its stage so the
  // floor sees it in the queue it's actually working from.
  const isPartialDelvPostReady = isPartialDelivery(j) && (j.stage_index || 0) >= 6;
  if (view === 'active')  return !isNewJob(j) && !isCtpQueue(j) && !isInDesign(j) && j.issuance_status !== 'pending' && !isDone(j) && !isStorage(j) && !isBlocked(j) && !isPartialDelvPostReady;
  if (view === 'storage') return isStorage(j) && !isPmChecked(j);
  // A job billed while still at Pasting (Partial Ready) is in In Progress too - the floor is still on it.
  if (view === 'billing') return isPmChecked(j);
  if (view === 'partial') return isPartialDelvPostReady && !isPmChecked(j);
  if (view === 'done')    return isDone(j) && !isShadePending(j);
  if (view === 'blocked') return isBlocked(j);
  // 'All' means all — New Jobs and the CTP queue used to be hidden here
  // because they have their own tabs, which made a freshly created job
  // look missing until you found the right tab.
  return true;
}
// One MIL group shown alone on the Jobs tab - its tile, opened from the MIL
// Products report (cleared by a Jobs tab click, Back, or leaving the tab).
let jobsMilFocus = null;
let jobsJobFocus = null;   // one job alone, opened from the Dashboard (owner, 2026-11-14)
function getFiltered() {
  if (jobsJobFocus) return jobs.filter(j => j && j.id === jobsJobFocus);
  if (jobsMilFocus) return jobs.filter(j => j && j.stock_group_name === jobsMilFocus && !j.deleted_at);
  return jobs.filter(j => jobPassesFilters(j) && jobInView(j, view));
}

// The Jobs tabs, in screen order.
function jobsTabsList() {
  return [['all','All'],['new','New Jobs'],['design','Design'],['ctp','CTP'],['pending','Pending Stock'],['active','In Progress'],['storage','Ready to Deliver'],['billing','Billing'],['partial','Partially Delivered'],['blocked','Blocked'],['done','Delivered']];
}
// While searching (job / name / company box, or PO box): the matching jobs
// that are NOT in the open tab, grouped by the tab they are in - one button
// per tab. A job number found in one other tab reads "E-350 is in New Jobs".
function searchElsewhereHtml() {
  if (!jobsSearchActive() || view === 'all') return '';
  const here = new Set(jobsListRows().map(j => j.id));
  const matches = jobsAndOld().filter(j => j && !here.has(j.id) && jobPassesFilters(j));
  if (!matches.length) return '';
  const claimed = new Set();
  const btns = [];
  const typed = jobNumberTyped(), exact = typed && matches.find(j => j.id === typed);   // that very job first, on its own
  if (exact) {
    const tab = jobsTabsList().find(([v]) => v !== 'all' && v !== view && jobInView(exact, v));
    if (tab) { claimed.add(exact.id); btns.push(`<button type="button" class="btn btn-sm" onclick="goToJobsTab('${tab[0]}')" style="font-weight:600;">E-${exact.id} is in <b>${tab[1]}</b> - Go</button>`); }
  }
  for (const [v, label] of jobsTabsList()) {
    if (v === 'all' || v === view) continue;
    const inTab = matches.filter(j => !claimed.has(j.id) && jobInView(j, v));
    if (!inTab.length) continue;
    inTab.forEach(j => claimed.add(j.id));
    const what = inTab.length === 1 ? `E-${inTab[0].id} is in <b>${label}</b>` : `${inTab.length} in <b>${label}</b>`;
    btns.push(`<button type="button" class="btn btn-sm" onclick="goToJobsTab('${v}')" style="font-weight:600;">${what} - Go</button>`);
  }
  if (!btns.length) return '';
  const tabLabel = (jobsTabsList().find(([v]) => v === view) || [, 'this tab'])[1];
  return `<div class="search-elsewhere" style="grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;margin-bottom:8px;background:#f8fafc;border:1px dashed #93c5fd;border-radius:8px;font-size:12px;color:var(--text2);">
    <span>${here.size ? 'Also found outside <b>' + esc(tabLabel) + '</b>:' : 'Not in <b>' + esc(tabLabel) + '</b> — found in:'}</span>${btns.join('')}
  </div>`;
}
// Jump to the tab a searched job is in, keeping the search.
function goToJobsTab(v) {
  setView(v);
  const list = document.getElementById('jobs-list');
  if (fitBox) pageScrollTo(0);
  else if (list && list.scrollIntoView) list.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

// Parses a stage timestamp written by fmtDMYT ("dd/mm/yyyy HH:MM") into
// a JS epoch ms. Returns 0 when missing/unparseable so callers can sort
// without crashing.
// Date Received by LM (owner, 2026-12-16): the day CTP finished the job and it went on to Pending Stock (the CTP stage
// marked done - by the CTP Station or the PM's Process). '' while the job is still at CTP; the printed card is then
// filled in by hand.
function jcLmReceivedISO(j) {
  const s0 = j && j.stages && typeof j.stages === 'object' ? j.stages[0] : null;
  if (!s0 || s0.status !== 'done') return '';
  const ms = s0.at ? Date.parse(s0.at) : parseStageTime(s0.time);
  return ms ? localDateISO(new Date(ms)) : '';
}
function parseStageTime(t) {
  if (!t) return 0;
  const m = String(t).match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (m) {
    const ts = new Date(+m[3], +m[2]-1, +m[1], +(m[4]||0), +(m[5]||0)).getTime();
    if (isFinite(ts)) return ts;
  }
  const ts = new Date(t).getTime();
  return isFinite(ts) ? ts : 0;
}

// Per-view ordering for the jobs list:
//   - Finished / Delivered / Blocked: newest-first by the relevant stage
//     timestamp, so the most recently finished / delivered / blocked job
//     sits on top.
//   - All other views: keep the default reverse-by-id (newest first).
function sortJobsForView(list) { return jobsListOrder(sortJobsNewest(list)); }   // Newest / Oldest first: jobs-paging.js
function sortJobsNewest(list) {
  if (view === 'storage' || view === 'done' || view === 'blocked') {
    const stageIdxFor = (j) => {
      if (view === 'storage') return STAGES.indexOf('Ready to Deliver');
      if (view === 'done')    return STAGES.length - 1;
      return j.stage_index || 0; // blocked: where it got blocked
    };
    return list.slice().sort((a, b) => {
      const ta = parseStageTime(a.stages && a.stages[stageIdxFor(a)] && a.stages[stageIdxFor(a)].time);
      const tb = parseStageTime(b.stages && b.stages[stageIdxFor(b)] && b.stages[stageIdxFor(b)].time);
      if (ta !== tb) return tb - ta;
      return b.id - a.id; // tiebreaker — newer id wins
    });
  }
  return list.slice().reverse();
}

// ── Render ────────────────────────────────────────────────────
// Render the corner date stamp. Hidden until a user is signed in (so it
// doesn't clutter the login screen) and on the operator role (their
// topbar is hidden anyway, so an absolute-positioned corner stamp would
// float over the station UI).
function renderAppDate() {
  const el = document.getElementById('app-date');
  if (!el) return;
  // Build the Refresh button + date stack once, BEFORE the operator/
  // logged-out early-return below — setMode() unconditionally touches
  // #app-date-refresh for every role, including operator's station mode
  // at boot. If this node didn't exist yet, that setMode() call threw
  // (Cannot set properties of null), which aborted init() and left
  // operators stuck on the loading animation forever, since the
  // hideLoadingScreen() call after it never ran. Rebuilding only the text
  // (not the whole node) on later calls also means the 5-minute heartbeat
  // below doesn't wipe out whatever display setMode() had set on the
  // button for the current tab.
  if (!el.querySelector('#app-date-refresh')) {
    el.innerHTML = `<button id="app-date-refresh" onclick="refreshCurrent()" title="Refresh">Refresh</button><div class="ad-stack"><div class="ad-day"></div><div class="ad-date"></div></div>`;
  }
  if (!currentUser || isOperator()) { el.style.display = 'none'; return; }
  el.style.display = 'flex';
  placeAppDate();
  const d = new Date();
  const day = d.toLocaleDateString('en-GB', { weekday: 'short' }).toUpperCase();
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  el.querySelector('.ad-day').textContent = day;
  el.querySelector('.ad-date').textContent = date;
}
// Heartbeat: re-render every 5 minutes so the day flips at midnight
// without a page reload. Cheap enough to leave on permanently.
setInterval(renderAppDate, 5 * 60 * 1000);

// Preprocess /logo.png into a white-on-transparent watermark. The original
// asset has a solid white background and dark calligraphy, so neither
// filter-only nor mix-blend-mode approaches produced clean output on the
// maroon hero. Drawing it to a canvas, knocking out near-white pixels to
// transparent, and recolouring everything else to solid white gives a
// crisp watermark that doesn't depend on blend-mode stacking contexts.
// Cached in module scope so the work happens once per page load.
let __cachedWhiteLogoUrl = null;
function buildWhiteLogo() {
  if (__cachedWhiteLogoUrl) return Promise.resolve(__cachedWhiteLogoUrl);
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const id = ctx.getImageData(0, 0, c.width, c.height);
        const d = id.data;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i+1], b = d[i+2];
          // Near-white pixels become transparent. Everything else (the
          // dark calligraphy and red accents) becomes solid white so the
          // shape reads cleanly against any dark background.
          if (r > 235 && g > 235 && b > 235) { d[i+3] = 0; }
          else { d[i] = 255; d[i+1] = 255; d[i+2] = 255; d[i+3] = 255; }
        }
        ctx.putImageData(id, 0, 0);
        __cachedWhiteLogoUrl = c.toDataURL('image/png');
        resolve(__cachedWhiteLogoUrl);
      } catch (e) { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = '/logo.png';
  });
}
// Topbar brand mark — same white-on-transparent processed logo as the
// hero banner's watermark, swapped in once so it composites cleanly onto
// the maroon topbar (the plain /logo.png shown until then is a colored
// circular crop that would otherwise sit oddly on the new background).
buildWhiteLogo().then(url => {
  const el = document.querySelector('.topbar-brand-logo');
  if (url && el) el.src = url;
  if (el && isPreviewEnv()) el.style.filter = 'brightness(0)';   // black on preview deploys, see below
});
// Preview deploys (the feature branch) wear a black logo - a black tab icon
// and a black topbar logo - so they're never mistaken for the live app
// (owner, 2026-10-22). Production is untouched.
if (isPreviewEnv()) {
  const icon = new Image();
  icon.onload = () => {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'); g.drawImage(icon, 0, 0, 32, 32);
    const px = g.getImageData(0, 0, 32, 32), d = px.data;
    for (let k = 0; k < d.length; k += 4) { const v = 255 - Math.round((d[k] + d[k + 1] + d[k + 2]) / 3); d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255; }   // white ground -> black, logo -> light
    g.putImageData(px, 0, 0);
    const url = c.toDataURL('image/png');
    document.querySelectorAll('link[rel="icon"]').forEach(l => { l.href = url; });
  };
  icon.src = '/favicon-32.png';
}

const isMilJobRow = j => !!(j && (j.stock_group_name || j.group_job_id));
// Ready notices (owner, 2026-11-18): a job forwarded to Ready to Deliver (from today on) shows under the date in
// green - job no., name, company - until the PM checks it or it leaves Ready.
const READY_NOTI_SINCE = Date.parse('2026-11-18T00:00:00+05:00');
function readyNotiAt(j) { const t = Date.parse((j && j.stages && j.stages[6] && j.stages[6].at) || ''); return isFinite(t) ? t : 0; }
function readyNotiJobs() {
  return (jobs || []).filter(j => j && !j.deleted_at && isStorage(j) && !isPmChecked(j) && readyNotiAt(j) >= READY_NOTI_SINCE)
    .sort((a, b) => readyNotiAt(b) - readyNotiAt(a));
}
function renderReadyNoti() {
  const el = document.getElementById('ready-noti');
  if (!el) return;
  const list = seeBtn('job_btn_pm_check') ? readyNotiJobs() : [];
  if (!list.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
  el.style.display = '';
  const keep = el.querySelector('.rn-list'), top = keep ? keep.scrollTop : 0;   // a redraw keeps where the list was scrolled to
  el.innerHTML = `<div class="rn-head">&#10004; Ready &middot; PM to bill (${list.length})</div><div class="rn-list">`
    + list.map(j => `<button type="button" class="rn-item" onclick="openEdit(${j.id})" title="Reached Ready to Deliver ${esc(fmtDMYT12(new Date(readyNotiAt(j))))} - open the job card"><b>E-${j.id}</b> ${esc(j.name || '')}<small>${esc(j.client || '')}</small></button>`).join('') + '</div>';
  const list2 = el.querySelector('.rn-list'); if (list2 && top) list2.scrollTop = top;
}
// Ready carton shippers by company (owner, 2026-11-30): the Carton Shippers (not unit cartons) still in Ready to
// Deliver - packed (Carton Shipper + Loose) less those delivered - one row until clicked, then each company's.
let shipNotiOpen = false;
function readyShippersLeft(j) {
  const packed = readyPacketsQtyTotal(j);
  if (!(packed > 0)) return 0;
  if (jobHasPerDeliveryShipper(j)) return Math.max(0, packed - jobShipperTotal(j));
  const R = readyCartonsTotal(j), D = totalDeliveredCartons(j);   // older deliveries: their share of the Ready cartons
  if (!(D > 0)) return packed;
  return R > 0 ? Math.max(0, Math.round(packed * Math.max(0, R - D) / R)) : 0;
}
function renderShipNoti() {
  const el = document.getElementById('ship-noti');
  if (!el) return;
  const by = new Map();
  for (const j of (jobs || [])) {
    if (!j || j.deleted_at || !inReadyTile(j)) continue;
    const n = readyShippersLeft(j);
    if (!(n > 0)) continue;
    const co = companyNameOf(j.client) || j.client || 'No company';
    by.set(co, (by.get(co) || 0) + n);
  }
  const list = [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (!list.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
  const total = list.reduce((a, x) => a + x[1], 0);
  el.style.display = '';
  const keep = el.querySelector('.sn-list'), top = keep ? keep.scrollTop : 0;
  el.innerHTML = `<div class="sn-box${shipNotiOpen ? ' is-open' : ''}">
    <button type="button" class="sn-head" onclick="toggleShipNoti()" title="${shipNotiOpen ? 'Close' : 'Each company\'s ready carton shippers'}">
      <span class="sn-title">Ready Carton Shippers</span><span class="sn-total">${total.toLocaleString()}</span><span class="sn-caret">&#9660;</span></button>
    <div class="sn-list">${list.map(([co, n]) => `<div class="sn-row"><span>${esc(co)}</span><b>${n.toLocaleString()}</b></div>`).join('')}</div></div>`;
  const l2 = el.querySelector('.sn-list'); if (l2 && top) l2.scrollTop = top;
}
function toggleShipNoti() {
  shipNotiOpen = !shipNotiOpen;
  const box = document.querySelector('#ship-noti .sn-box');
  if (box) { box.classList.toggle('is-open', shipNotiOpen); const h = box.querySelector('.sn-head'); if (h) h.title = shipNotiOpen ? 'Close' : 'Each company\'s ready carton shippers'; }
}
// Ready cartons not shipped yet: Ready to Delivery Qty minus what was delivered.
function readyLeftCartons(j) { return Math.max(0, readyCartonsTotal(j) - totalDeliveredCartons(j)); }
// The Ready to Deliver tile: jobs at Ready, and partly delivered jobs with Ready cartons still waiting.
function inReadyTile(j) { return !!j && !isDone(j) && (isStorage(j) || (isPartialDelivery(j) && readyLeftCartons(j) > 0)); }
// Warnings panel (owner, 2026-11-20): every job showing a warning sign - newest job first. Click = go to its tile.
function warnNotiJobs() {
  const out = [];
  for (const j of (jobs || [])) {
    if (!j || j.deleted_at) continue;
    let w = [];
    try { w = jobWarnings(j); } catch (e) { w = []; }
    if (w.length) out.push({ j, w });
  }
  return out.sort((a, b) => b.j.id - a.j.id);
}
function renderWarnNoti() {
  const el = document.getElementById('warn-noti');
  if (!el) return;
  const list = warnNotiJobs();
  if (!list.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
  el.style.display = '';
  const keep = el.querySelector('.wn-list'), top = keep ? keep.scrollTop : 0;
  el.innerHTML = `<div class="wn-head">&#9888; Warnings (${list.length})</div><div class="wn-list">`
    + list.map(({ j, w }) => `<button type="button" class="wn-item" onclick="goToJobTile(${j.id})" title="${esc(w.map(x => x.title).join(', '))} - go to the job"><b>E-${j.id}</b><span class="wn-tags">${[...new Set(w.map(x => x.tag))].map(t => `<span class="wn-tag">${esc(t)}</span>`).join('')}</span><small>${esc(j.name || '')}</small></button>`).join('') + '</div>';
  const l2 = el.querySelector('.wn-list'); if (l2 && top) l2.scrollTop = top;
}
