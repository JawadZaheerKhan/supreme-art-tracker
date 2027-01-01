// ── Client portal ────────────────────────────────────────────
// Cached list of visible jobs for the signed-in client. Populated by
// loadClientJobs(), read by renderClientJobs(). Kept separate from the
// internal `jobs` global so a bug in the internal renderer can't leak
// data the client wasn't supposed to see (which is already server-filtered).
let clientJobs = [];
let clientPortalFilter = '';

// Shared hero card for both the client portal and the admin Client
// View tab. Same visual as the internal jobs hero but with a search
// field instead of + New Job / View All Jobs.
function renderClientHero(elId, opts) {
  const el = document.getElementById(elId);
  if (!el) return;
  opts = opts || {};
  // Greeting is "Hello, <name>" — for a real client that's their own name;
  // for the admin's Client View tab, the caller passes the picked company
  // so the preview matches what a client of that company would see.
  const name = opts.greetingName
    || (currentUser && (currentUser.name || currentUser.email || '').split(/[ @]/)[0])
    || 'there';
  const filterId = opts.filterId || 'client-hero-filter';
  const currentVal = esc(opts.filterValue || '');
  const onInput = esc(opts.onInputHandler || '');
  // Slim hero (owner, 2026-10-21): the given controls (sub-tabs, company
  // picker) move into the banner and the logo goes. Hold the nodes before
  // innerHTML replaces the banner, then put them back in.
  if (opts.tools) {
    const tools = opts.tools.map(id => document.getElementById(id)).filter(Boolean);
    el.classList.add('hero-card--slim');
    el.innerHTML = `
    <div class="hero-text">
      <div class="hero-greet">Hello, ${esc(name)}</div>
      <div class="hero-cta" style="align-items:center;">
        <input type="text" id="${esc(filterId)}" value="${currentVal}" oninput="${onInput}(this.value)"
               placeholder="Search job name, PO No., Batch No., Date..."
               style="flex:1;padding:10px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.35);background:rgba(255,255,255,0.95);color:var(--text);font-size:14px;">
      </div>
      <div class="hero-tools"></div>
    </div>`;
    el.querySelector('.hero-tools').append(...tools);
    return;
  }
  el.innerHTML = `
    <div class="hero-text">
      <div class="hero-greet">Hello, ${esc(name)}</div>
      <div class="hero-cta" style="align-items:center;">
        <input type="text" id="${esc(filterId)}" value="${currentVal}" oninput="${onInput}(this.value)"
               placeholder="Search job name, PO No., Batch No., Date..."
               style="min-width:280px;flex:1;max-width:520px;padding:10px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.35);background:rgba(255,255,255,0.95);color:var(--text);font-size:14px;">
      </div>
    </div>
    <div class="hero-mark">
      <img class="hero-mark-img" alt="Supreme Art" onerror="this.style.display='none'">
      <div class="hero-mark-text">Supreme Art (Pvt) Ltd.</div>
    </div>`;
  const markImg = el.querySelector('.hero-mark-img');
  if (markImg) buildWhiteLogo().then(url => { if (url && markImg) markImg.src = url; });
}

// Case-insensitive substring match across the client-facing search fields.
// Dates are matched against the raw ISO/date string AND the dd/mm/yyyy
// formatted version, so a client typing "05/08/2026" finds a job with
// deadline 2026-08-05.
function filterClientJobs(rows, text) {
  const q = (text || '').trim().toLowerCase();
  if (!q) return rows;
  const fmtSafe = (v) => { try { return v ? fmtDMY(v) : ''; } catch { return ''; } };
  return (rows || []).filter(j => {
    const hay = [
      j.name, j.ref, j.bno,
      j.deadline, fmtSafe(j.deadline),
      j.dateissued, fmtSafe(j.dateissued),
    ].map(v => String(v || '')).join(' ');
    return searchMatch(hay, q);
  });
}
function onClientPortalSearch(v) {
  clientPortalFilter = v || '';
  renderClientJobs();
}

async function loadClientJobs(showToast) {
  const listEl = document.getElementById('client-portal-list');
  if (!listEl) return;
  if (!clientJobs.length && !showToast) {
    listEl.innerHTML = `<div class="empty" style="padding:32px;text-align:center;color:var(--text2);">Loading&hellip;</div>`;
  }
  try {
    // Load stockGroups in parallel so the client's summary + group
    // tiles read the group entity's own po_qty (never the sum of
    // sub jobs). Endpoint is client-scoped server-side.
    const [clientRes] = await Promise.all([
      api('GET', '/api/client/jobs'),
      loadStockGroups(),
    ]);
    clientJobs = clientRes;
    renderClientJobs();
    refreshClientAnim('client-portal');
    if (showToast) notify('Refreshed');
  } catch (e) {
    listEl.innerHTML = `<div class="empty" style="padding:32px;text-align:center;color:#A32D2D;">Could not load your jobs: ${esc(e.message || String(e))}</div>`;
  }
}

function renderClientJobs() {
  const rows = filterClientJobs(clientJobs, clientPortalFilter);
  const emptyForFilter = clientPortalFilter && clientJobs.length > 0;
  renderClientSummary(rows, 'client-portal-summary');
  renderClientJobCardsInto('client-portal-list', rows, {
    emptyTitle: emptyForFilter ? 'No jobs match your search.' : 'No jobs are visible to your account yet.',
    emptyHint:  emptyForFilter ? 'Try a different word from the job name, PO No., Batch No., or paper type.' : 'When Supreme Art shares a job with your company, it will appear here.',
  });
}
// Two-table summary shown above the tiles in BOTH the client portal
// (real client login) and the admin Client View preview. Job-by-job
// numbers on top, shipment log below — same "reports"-style tabular
// shape the owner asked for, scoped to the signed-in client's own
// jobs. Uses the shared .report-scroll-wrap so column headers stick
// and the horizontal scrollbar sits at a fixed spot on wide tables.
// Clicking a row in the Client View / client portal Summary jumps to and
// briefly highlights that job's tile further down the page. jobId is the
// tile's own id — for a Mil Products (group) row that's the representative
// sub job's id, since the group tile is built from that job's DOM node.
// Whole-tile click handler for the admin Jobs tab. Opens the job's edit
// modal, but only when the click didn't originate from an interactive
// control inside the tile — buttons, inputs, labels, selects, textareas,
// details/summary and any element carrying its own onclick (stage dots,
// the linked-compare badge, the ⋯ menu, the paper-issue button, etc.)
// keep doing their own thing. Also ignores clicks whose target is the
// tile's own writable inner areas (checkbox for bulk-select).
function onJobTileClick(e, jobId) {
  const t = e.target;
  if (!t || t === null) return;
  // .job-tile itself carries the onclick — closest('[onclick]') would
  // match the tile itself and swallow every click. Only bail when the
  // interactive element is INSIDE the tile, not the tile itself.
  // Track view uses .job-tile, Compact view uses .job-card. Match either.
  const tile = t.closest('.job-tile, .job-card');
  const interactive = t.closest('button, a, input, label, select, textarea, details, summary, [contenteditable="true"]');
  if (interactive && interactive !== tile) return;
  // Anything else with its own onclick strictly INSIDE the tile — e.g.
  // the linked-badge <span onclick="..."> and stage badges — has already
  // called stopPropagation, so this handler wouldn't fire for them. Belt
  // and braces: if an inner element with its own onclick somehow forgot
  // to stop, still respect it.
  let n = t;
  while (n && n !== tile) {
    if (n.hasAttribute && n.hasAttribute('onclick')) return;
    n = n.parentElement;
  }
  openEdit(jobId);
}

function scrollToClientTile(jobId) {
  jobsListEnsureTile(jobId);
  const el = document.getElementById('cv-tile-' + jobId);
  if (!el) { notify("Couldn't find that job's tile — try Refresh."); return; }
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('cv-tile-jump-flash');
  void el.offsetWidth; // restart the animation if the same tile was just flashed
  el.classList.add('cv-tile-jump-flash');
  setTimeout(() => el.classList.remove('cv-tile-jump-flash'), 1600);
}

// Compare-side-panel for the linked-job badge in Client View. The client
// wants to see BOTH linked jobs at once (they share cost / printed
// together), so instead of scrolling the page we clone the partner's
// tile into a fixed panel on the right side of the viewport. Clicking
// the same linked badge again closes the panel (toggle). Falls back to
// a scroll-and-flash if the partner tile isn't rendered in this
// filtered view (different client, hidden by a filter, etc.).
function openLinkedJobCompare(jobId) {
  jobsListEnsureTile(jobId);
  const src = document.getElementById('cv-tile-' + jobId);
  if (!src) {
    // Nothing to clone — behave like the old scroll helper so the user at
    // least gets the "not visible" toast rather than a silent no-op.
    scrollToClientTile(jobId);
    return;
  }
  const existing = document.getElementById('cv-compare-panel');
  if (existing) {
    const showing = existing.getAttribute('data-job-id');
    existing.remove();
    // Second click on the same linked badge closes the panel.
    if (String(showing) === String(jobId)) return;
  }
  // Match the live tile's natural rendered width so the clone in the
  // panel looks identical to a normal tile, not stretched to fit the
  // panel. Fall back to a sensible desktop tile width if measurement
  // fails (element hidden, zero-width, etc.).
  const srcRect = src.getBoundingClientRect();
  const tileW = Math.max(240, Math.round(srcRect.width) || 340);
  const panel = document.createElement('div');
  panel.id = 'cv-compare-panel';
  panel.className = 'cv-compare-panel';
  panel.setAttribute('data-job-id', String(jobId));
  // Panel width = tile width + horizontal padding of the body (12px * 2).
  // Cap at viewport width - 24px so it can't overflow on narrow desktops.
  const panelW = Math.min(tileW + 24, Math.max(240, window.innerWidth - 24));
  panel.style.width = panelW + 'px';
  const clone = src.cloneNode(true);
  // Lock the clone to the source tile's natural width; do NOT let it
  // stretch to fill the panel body.
  clone.style.width = tileW + 'px';
  clone.style.maxWidth = tileW + 'px';
  clone.style.flex = '0 0 auto';
  // Strip ids in the clone so no id collides with the live tile still
  // rendered on the page (querySelector('#cv-tile-<id>') must keep
  // resolving to the original).
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  // Also drop any linked-badge inside the clone so it can't recursively
  // open another panel targeting the original job.
  clone.querySelectorAll('span.badge[onclick*="openLinkedJobCompare"], span.badge[onclick*="scrollToClientTile"]').forEach(n => {
    n.removeAttribute('onclick');
    n.style.cursor = 'default';
  });
  const head = document.createElement('div');
  head.className = 'cv-compare-head';
  head.innerHTML = `
    <span class="cv-compare-title">
      <span>Compare with</span>
      <span class="badge">E-${jobId}</span>
    </span>
    <button type="button" class="cv-compare-close" title="Close (Esc)" aria-label="Close compare panel">&times;</button>
  `;
  head.querySelector('.cv-compare-close').addEventListener('click', () => panel.remove());
  const body = document.createElement('div');
  body.className = 'cv-compare-body';
  body.appendChild(clone);
  panel.appendChild(head);
  panel.appendChild(body);
  document.body.appendChild(panel);
  // Esc closes.
  const onKey = (e) => {
    if (e.key === 'Escape') {
      panel.remove();
      document.removeEventListener('keydown', onKey);
    }
  };
  document.addEventListener('keydown', onKey);
  // Briefly flash the ORIGINAL tile on the page too, so the eye can find
  // it once the panel is open — same visual cue as the old scroll jump.
  src.classList.remove('cv-tile-jump-flash');
  void src.offsetWidth;
  src.classList.add('cv-tile-jump-flash');
  setTimeout(() => src.classList.remove('cv-tile-jump-flash'), 1600);
}

// Plain-value snapshot of the last renderClientSummary() call per
// containerId, so exportClientSummary() can build an Excel workbook
// without recomputing anything — same numbers as what's on screen.
const clientSummaryCache = {};

function renderClientSummary(rows, containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!Array.isArray(rows) || rows.length === 0) { el.innerHTML = ''; clientSummaryCache[containerId] = null; return; }
  const fmtN = n => (n || n === 0) ? Number(n).toLocaleString() : '';
  const stageOf = j => {
    if (isDone(j)) return 'Delivered';
    if (isBlocked(j)) return 'Blocked';
    if (isInDesign(j)) return 'Design';
    if (isNewJob(j)) return 'New Job';
    if (isCtpQueue(j)) return ctpAwaitingStock(j) ? 'CTP · Pending Stock' : 'CTP';
    if (j.issuance_status === 'pending') return 'Pending Stock';
    return STAGES[j.stage_index || 0] || '—';
  };
  // Two-table split — owner ask: normal jobs and MIL (group) jobs
  // read differently, so they get their own tables with columns
  // tailored to each context. Group rows AGGREGATE across sub-jobs
  // (PO Qty / Ready / Shipped are sums), matching how the group tile
  // works in the Client View.
  const groupedByName = new Map();
  const normalRows = [];
  for (const j of rows) {
    if (j && j.stock_group_name) {
      if (!groupedByName.has(j.stock_group_name)) groupedByName.set(j.stock_group_name, []);
      groupedByName.get(j.stock_group_name).push(j);
    } else {
      normalRows.push(j);
    }
  }
  const th = 'style="text-align:left;padding:8px 8px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thR = 'style="text-align:right;padding:8px 8px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';

  // NORMAL JOBS TABLE — Product | Code | PO No. | Batch No. | PO Qty | Ready | Shipped | Status
  // exportJobsRows mirrors this table's plain values (not HTML) so
  // exportClientSummary() can build an Excel sheet without recomputing
  // anything — same numbers as what's on screen, guaranteed.
  let normalTable = '';
  const exportJobsRows = [];
  if (normalRows.length) {
    const nTotals = { poQty: 0, ready: 0, shipped: 0 };
    const normalHtml = normalRows.map(j => {
      const poQty      = parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) || 0;
      let   ready      = readyCartonsTotal(j) || 0;
      if (!ready && isPartialReady(j)) ready = pastedCartonsTotal(j) || 0;
      const shipped    = totalDeliveredCartons(j) || 0;
      nTotals.poQty      += poQty;
      nTotals.ready      += ready;
      nTotals.shipped    += shipped;
      exportJobsRows.push({ product: j.name || '', code: j.jobcode || '', poNo: j.ref || '', batchNo: j.bno || '', poQty, ready, shipped, status: stageOf(j) });
      return `<tr class="cv-summary-row" data-job-id="${j.id}" style="border-bottom:1px solid var(--border);" onclick="scrollToClientTile(${j.id})" title="Jump to this job's tile below">
        <td style="padding:6px 8px;">${esc(j.name || '')}</td>
        <td style="padding:6px 8px;">${esc(j.jobcode || '')}</td>
        <td style="padding:6px 8px;">${esc(j.ref || '')}</td>
        <td style="padding:6px 8px;">${esc(j.bno || '')}</td>
        <td style="padding:6px 8px;text-align:right;">${fmtN(poQty)}</td>
        <td style="padding:6px 8px;text-align:right;font-weight:600;color:#166534;">${fmtN(ready)}</td>
        <td style="padding:6px 8px;text-align:right;">${fmtN(shipped)}</td>
        <td style="padding:6px 8px;">${esc(stageOf(j))}</td>
      </tr>`;
    }).join('');
    normalTable = `
      <div style="margin-bottom:16px;">
        <div style="font-size:12px;color:var(--text2);text-transform:uppercase;letter-spacing:0.05em;font-weight:700;margin-bottom:6px;">Jobs · ${normalRows.length} record${normalRows.length===1?'':'s'}</div>
        <div class="report-scroll-wrap" style="max-height:calc(100vh - 520px);max-height:calc(100dvh - 520px);min-height:180px;">
          <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:12.5px;min-width:max-content;">
            <thead>
              <tr style="background:var(--bg2);">
                <th ${th}>Product</th>
                <th ${th}>Code</th>
                <th ${th}>PO No.</th>
                <th ${th}>Batch No.</th>
                <th ${thR}>PO Qty</th>
                <th ${thR}>Ready</th>
                <th ${thR}>Shipped</th>
                <th ${th}>Status</th>
              </tr>
            </thead>
            <tbody>${normalHtml}</tbody>
            <tfoot>
              <tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
                <td colspan="4" style="padding:8px;text-align:right;color:var(--text2);">Totals</td>
                <td style="padding:8px;text-align:right;">${fmtN(nTotals.poQty)}</td>
                <td style="padding:8px;text-align:right;color:#166534;">${fmtN(nTotals.ready)}</td>
                <td style="padding:8px;text-align:right;">${fmtN(nTotals.shipped)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>`;
  }

  // GROUP (MIL) PRODUCTS TABLE — Product | Code | Batch No. | PO Qty | Ready | Shipped | Shipments | Status
  // Every metric is summed across sub-jobs. Batch numbers are deduped
  // and joined; Code comes from the group's oldest/representative job.
  let groupTable = '';
  const exportGroupRows = [];
  if (groupedByName.size) {
    const gTotals = { poQty: 0, ready: 0, shipped: 0, shipCount: 0 };
    const groupHtmlRows = [];
    for (const [gName, gJobs] of groupedByName) {
      const stats = groupStats(gJobs);
      const repr  = groupRepresentative(gJobs);
      // Owner rule: PO Qty on MIL Products is ALWAYS the group's own
      // po_qty when a group entity exists. Never fall back to a
      // sum-of-members even when po_qty is null/empty — falling back
      // there gave the confusing "800,000" for cox-2 test (4 subs at
      // 200,000 each) instead of the group's own 200,000. Legacy
      // groups without an entity keep summing.
      const groupId  = (gJobs.find(j => j && j.group_job_id) || {}).group_job_id || null;
      const groupEnt = groupId ? stockGroupById(groupId) : null;
      const poQty = groupEnt
        ? (parseFloat(String(groupEnt.po_qty || '').replace(/[^0-9.\-]/g,'')) || 0)
        : gJobs.reduce((s, j) => s + (parseFloat(String(j.qty||'').replace(/[^0-9.\-]/g,''))||0), 0);
      const product = (groupEnt && groupEnt.product) || gName;
      const codeVal = (groupEnt && groupEnt.jobcode) || (repr && repr.jobcode) || '';
      // Ready: unshipped ready + partial-ready pasted, mirroring
      // groupStats' ready-in-hand logic so the number matches the tile.
      const shipped = gJobs.reduce((s, j) => s + (totalDeliveredCartons(j) || 0), 0);
      const ready   = (stats.ready || 0) + shipped;   // ready produced total (in hand + already shipped)
      const shipCount = gJobs.reduce((s, j) => s + ((Array.isArray(j.deliveries) ? j.deliveries.length : 0)), 0);
      gTotals.poQty     += poQty;
      gTotals.ready     += ready;
      gTotals.shipped   += shipped;
      gTotals.shipCount += shipCount;
      exportGroupRows.push({ product, code: codeVal, poQty, ready, shipped, shipCount });
      groupHtmlRows.push(`<tr class="cv-summary-row" data-job-id="${repr.id}" data-group="${esc(repr.stock_group_name || '')}" style="border-bottom:1px solid var(--border);" onclick="scrollToClientTile(${repr.id})" title="Jump to this group's tile below">
        <td style="padding:6px 8px;font-weight:700;">${esc(product)}</td>
        <td style="padding:6px 8px;">${esc(codeVal)}</td>
        <td style="padding:6px 8px;text-align:right;">${fmtN(poQty)}</td>
        <td style="padding:6px 8px;text-align:right;font-weight:600;color:#166534;">${fmtN(ready)}</td>
        <td style="padding:6px 8px;text-align:right;">${fmtN(shipped)}</td>
        <td style="padding:6px 8px;text-align:right;">${fmtN(shipCount)}</td>
      </tr>`);
    }
    groupTable = `
      <div style="margin-bottom:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <div style="font-size:12px;color:var(--text2);text-transform:uppercase;letter-spacing:0.05em;font-weight:700;">Mil Products · ${groupedByName.size} record${groupedByName.size===1?'':'s'}</div>
          <button class="btn btn-sm" onclick="exportClientMilProducts('${containerId}')">Export to Excel</button>
        </div>
        <div class="report-scroll-wrap" style="max-height:calc(100vh - 520px);max-height:calc(100dvh - 520px);min-height:180px;">
          <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:12.5px;min-width:max-content;">
            <thead>
              <tr style="background:var(--bg2);">
                <th ${th}>Product</th>
                <th ${th}>Code</th>
                <th ${thR}>Mil Qty</th>
                <th ${thR}>Ready</th>
                <th ${thR}>Shipped</th>
                <th ${thR}>Shipments</th>
              </tr>
            </thead>
            <tbody>${groupHtmlRows.join('')}</tbody>
            <tfoot>
              <tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
                <td colspan="2" style="padding:8px;text-align:right;color:var(--text2);">Totals</td>
                <td style="padding:8px;text-align:right;">${fmtN(gTotals.poQty)}</td>
                <td style="padding:8px;text-align:right;color:#166534;">${fmtN(gTotals.ready)}</td>
                <td style="padding:8px;text-align:right;">${fmtN(gTotals.shipped)}</td>
                <td style="padding:8px;text-align:right;">${fmtN(gTotals.shipCount)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>`;
  }

  const jobsTable = normalTable + groupTable;
  // Flatten every job's deliveries[] into a single log, newest first.
  // Notes field holds the challan number in this app.
  const ships = [];
  for (const j of rows) {
    const arr = Array.isArray(j.deliveries) ? j.deliveries : [];
    for (const d of arr) {
      if (!d) continue;
      ships.push({ ...d, job: j });
    }
  }
  ships.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  let shipsTable = '';
  if (ships.length) {
    const shipTotals = ships.reduce((s, d) => s + (parseFloat(String(d.cartons || '').replace(/[^0-9.\-]/g, '')) || 0), 0);
    // A shipment on a group's sub job doesn't have its own tile in the
    // list below (sub jobs collapse into one group tile) — jump to the
    // group's representative tile instead when that's the case.
    const tileIdFor = j => {
      if (j.stock_group_name && groupedByName.has(j.stock_group_name)) {
        return groupRepresentative(groupedByName.get(j.stock_group_name)).id;
      }
      return j.id;
    };
    const shipRows = ships.map(d => `<tr class="cv-summary-row" style="border-bottom:1px solid var(--border);" onclick="scrollToClientTile(${tileIdFor(d.job)})" title="Jump to this job's tile below">
      <td style="padding:6px 8px;white-space:nowrap;">${d.date ? esc(fmtDMY(d.date)) : ''}</td>
      <td style="padding:6px 8px;font-weight:600;">E-${d.job.id}</td>
      <td style="padding:6px 8px;">${esc(d.job.name || '')}</td>
      <td style="padding:6px 8px;">${esc(d.po_no || '')}</td>
      <td style="padding:6px 8px;">${esc(d.batch_no || '')}</td>
      <td style="padding:6px 8px;">${esc(deliveryChallanText(d))}</td>
      <td style="padding:6px 8px;text-align:right;font-weight:600;">${fmtN(parseFloat(String(d.cartons || '').replace(/[^0-9.\-]/g, '')) || 0)}</td>
    </tr>`).join('');
    shipsTable = `
      <div style="margin-top:14px;">
        <div style="font-size:12px;color:var(--text2);text-transform:uppercase;letter-spacing:0.05em;font-weight:700;margin-bottom:6px;">Shipments · ${ships.length} record${ships.length===1?'':'s'}</div>
        <div class="report-scroll-wrap" style="max-height:calc(100vh - 460px);max-height:calc(100dvh - 460px);min-height:180px;">
          <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:12.5px;min-width:max-content;">
            <thead>
              <tr style="background:var(--bg2);">
                <th ${th}>Date</th>
                <th ${th}>Job ID</th>
                <th ${th}>Product</th>
                <th ${th}>PO No.</th>
                <th ${th}>Batch No.</th>
                <th ${th}>Challan No.</th>
                <th ${thR}>Delivered UC Qty</th>
              </tr>
            </thead>
            <tbody>${shipRows}</tbody>
            <tfoot>
              <tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
                <td colspan="6" style="padding:8px;text-align:right;color:var(--text2);">Total cartons shipped</td>
                <td style="padding:8px;text-align:right;">${fmtN(shipTotals)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>`;
  }
  const normalCount = normalRows.length;
  const groupCount  = groupedByName.size;
  clientSummaryCache[containerId] = { exportJobsRows, exportGroupRows, ships };
  el.innerHTML = `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:14px 16px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
        <div style="font-size:14px;font-weight:700;color:var(--text);">Summary</div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <div style="font-size:11px;color:var(--text2);">${normalCount} job${normalCount===1?'':'s'}${groupCount ? ` · ${groupCount} mil product${groupCount===1?'':'s'}` : ''} · ${ships.length} shipment${ships.length===1?'':'s'}</div>
          <button class="btn btn-sm" onclick="exportClientSummary('${containerId}')">Export to Excel</button>
        </div>
      </div>
      ${jobsTable}
      ${shipsTable}
    </div>`;
}

// Three-sheet workbook — Jobs / Mil Products / Shipments — matching
// exactly what's on screen for this Summary panel (real client portal
// or the admin's Client View preview, whichever called render last).
async function exportClientSummary(containerId) {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const cache = clientSummaryCache[containerId];
  if (!cache || (!cache.exportJobsRows.length && !cache.exportGroupRows.length && !cache.ships.length)) {
    notify('Nothing to export — empty summary.'); return;
  }
  const wb = XLSX.utils.book_new();
  const autoWidth = (aoa) => aoa[0].map((h, i) => ({
    wch: Math.max(String(h).length, ...aoa.slice(1).map(r => String(r[i] ?? '').length)) + 2
  }));
  if (cache.exportJobsRows.length) {
    const aoa = [['Product','Code','PO No.','Batch No.','PO Qty','Ready','Shipped','Status']];
    for (const r of cache.exportJobsRows) aoa.push([r.product, r.code, r.poNo, r.batchNo, r.poQty, r.ready, r.shipped, r.status]);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = autoWidth(aoa);
    XLSX.utils.book_append_sheet(wb, ws, 'Jobs');
  }
  if (cache.exportGroupRows.length) {
    const aoa = [['Product','Code','Mil Qty','Ready','Shipped','Shipments']];
    for (const r of cache.exportGroupRows) aoa.push([r.product, r.code, r.poQty, r.ready, r.shipped, r.shipCount]);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = autoWidth(aoa);
    XLSX.utils.book_append_sheet(wb, ws, 'Mil Products');
  }
  if (cache.ships.length) {
    const aoa = [['Date','Job ID','Product','PO No.','Batch No.','Challan No.','Delivered UC Qty']];
    for (const d of cache.ships) {
      aoa.push([
        d.date ? fmtDMY(d.date) : '',
        'E-' + d.job.id,
        d.job.name || '',
        d.po_no || '',
        d.batch_no || '',
        deliveryChallanText(d),
        parseFloat(String(d.cartons || '').replace(/[^0-9.\-]/g, '')) || 0,
      ]);
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = autoWidth(aoa);
    XLSX.utils.book_append_sheet(wb, ws, 'Shipments');
  }
  const stamp = localDateISO();
  XLSX.writeFile(wb, `supreme-art-client-summary-${stamp}.xlsx`);
  notify('Exported!');
}

// Mil Products only — single-sheet export for whoever just wants the
// group/MIL numbers without the Jobs and Shipments tables tagging along.
async function exportClientMilProducts(containerId) {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const cache = clientSummaryCache[containerId];
  if (!cache || !cache.exportGroupRows.length) { notify('Nothing to export — no Mil Products rows.'); return; }
  const aoa = [['Product','Code','Mil Qty','Ready','Shipped','Shipments']];
  for (const r of cache.exportGroupRows) aoa.push([r.product, r.code, r.poQty, r.ready, r.shipped, r.shipCount]);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = aoa[0].map((h, i) => ({
    wch: Math.max(String(h).length, ...aoa.slice(1).map(r => String(r[i] ?? '').length)) + 2
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Mil Products');
  const stamp = localDateISO();
  XLSX.writeFile(wb, `supreme-art-mil-products-${stamp}.xlsx`);
  notify('Exported!');
}

// Shared renderer for BOTH the real client portal and the admin Client
// View tab. Reuses renderJobCard so the tile look, machine SVG, ribbon
// dots, and hover animations are identical to the Jobs Track view.
// The projected row shape (from buildClientJobsView on the server) is
// compatible with the internal job shape renderJobCard reads.
function renderClientJobCardsInto(elId, rows, opts) {
  const listEl = document.getElementById(elId);
  if (!listEl) return;
  opts = opts || {};
  if (!Array.isArray(rows) || rows.length === 0) {
    listEl.innerHTML = `<div class="empty" style="padding:40px;text-align:center;color:var(--text2);">
      <div style="font-size:15px;font-weight:600;color:var(--text);margin-bottom:6px;">${esc(opts.emptyTitle || 'No jobs visible.')}</div>
      ${opts.emptyHint ? `<div style="font-size:13px;">${esc(opts.emptyHint)}</div>` : ''}
    </div>`;
    return;
  }
  // Collapse grouped jobs into a single tile each (FIFO, oldest first).
  const seenGrps = new Set();
  const html = rows.map(j => {
    if (j && j.stock_group_name) {
      if (seenGrps.has(j.stock_group_name)) return '';
      seenGrps.add(j.stock_group_name);
      const gJobs = rows.filter(r => r && r.stock_group_name === j.stock_group_name);
      return renderClientGroupTile(j.stock_group_name, gJobs, { adminControls: !!opts.adminControls });
    }
    return renderJobCard(j, { clientPreview: true, adminControls: !!opts.adminControls });
  }).join('');
  listEl.innerHTML = `<div class="jobs-list--cards">${html}</div>`;
}

