// ── Offcut / Returns queue (owner, 2026-12-11) ──
// The offcut cut off a job's board, an over-issue's Add to Offcut / Send Back and old paper sent to offcut wait here -
// not in stock yet. The PM issues it to another job (Issue Offcut Stock on that job, or from here); the store accepts
// the rest: offcut goes into its paper tagged OFFCUT, a return back into the paper it came from - both in the Returns
// report (Stock In is Delivery only, so the same board never counts twice).
let offcutQueue = [];
// A Stock Out row of offcut issued to a job from the queue (the server marks its notes).
function txIsQueueOffcutOut(t) { return !!t && (+t.change || 0) < 0 && /^OFFCUT from Job E-\d+ \(Offcut queue #/.test(t.notes || ''); }
function canSeeOffcutQueue()    { return isSuperAdmin() || hasPerm('inv_btn_offcut_queue_accept', 'view') || hasPerm('job_btn_offcut_queue_issue', 'view'); }
// The store keeper's call, never the PM's (owner, 2026-12-18): the PM can issue offcuts to other jobs, but accepting
// the rest into the store is only Super Admin / Admin / Store Manager.
function canAcceptOffcutQueue() { return isSuperAdmin() || (hasPerm('inv_btn_offcut_queue_accept') && !isProductionManager()); }
function canIssueOffcutQueue()  { return isSuperAdmin() || hasPerm('job_btn_offcut_queue_issue'); }
async function loadOffcutQueue() {
  if (!canSeeOffcutQueue()) { offcutQueue = []; syncOffcutQueueBtns(); return; }
  try { offcutQueue = await api('GET', '/api/offcut-queue'); } catch (e) { /* keep what we had */ }
  syncOffcutQueueBtns();
}
function offcutQueuePending() { return (offcutQueue || []).filter(q => q && q.status === 'pending' && q.remaining > 0); }
// Offcut still to come (owner, 2026-12-11): a job with a cut whose paper is not issued yet. Its leftover joins the queue
// on the issue; till then it shows red in the queue and the paper pickers so the PM can plan it into another job.
function offcutComingRows() {
  if (!canSeeOffcutQueue() || typeof jobs === 'undefined') return [];
  const out = [];
  for (const j of (jobs || [])) {
    if (!j || j.deleted_at || (j.stage_index || 0) >= STAGES.length - 1) continue;
    const p = j.particulars || {};
    const papers = [
      { source: 'primary', ref: j, need: (j.issuance_status === 'pending' || ctpAwaitingStock(j) || isPartialIssuance(j)) ? jobStockNeedSheets(j) : 0 },
      { source: 'secondary', ref: p.secondary_paper || {}, need: p.secondary_paper ? secondaryPendingSheets(j, 'secondary_paper') : 0 },
      { source: 'third', ref: p.third_paper || {}, need: p.third_paper ? secondaryPendingSheets(j, 'third_paper') : 0 },
    ];
    for (const pp of papers) {
      if (!pp.ref.inventory_item_id || !pp.ref.offcut_size || !(pp.need > 0)) continue;
      const it = inventoryAll.find(i => i.id === Number(pp.ref.inventory_item_id));
      if (!it) continue;
      const sheets = Math.round(pp.need);
      out.push({ coming: true, job_id: j.id, job_name: j.name || '', job_client: j.client || '', source: pp.source,
        paper_type: it.paper_type, size: pp.ref.offcut_size, gsm: it.gsm, brand: null, cut_size: pp.ref.cut_size || '',
        cut_from_size: it.size, sheets, remaining: sheets, ps: packetSize(it.paper_type) });
    }
  }
  return out;
}
const OQ_COMING_TAG = '<span style="display:inline-block;padding:1px 7px;border-radius:9px;background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;font-size:10.5px;font-weight:800;letter-spacing:.03em;white-space:nowrap;">&#9203; OFFCUT COMING</span>';
// Which jobs picked this queued / coming offcut: scans every job's three papers for a particulars.offcut_from that
// points at this row (its queue_id for a waiting row, its source job_id + coming flag for an OFFCUT COMING row). So
// the PM sees at a glance that the offcut is already planned onto another card (owner, 2026-12-17).
function oqAssignedRows(opts) {
  if (typeof jobs === 'undefined' || !Array.isArray(jobs)) return [];
  const out = [];
  for (const j of jobs) {
    if (!j || j.deleted_at) continue;
    if (opts.sourceJobId && Number(j.id) === Number(opts.sourceJobId)) continue;
    const p = j.particulars || {};
    const papers = [
      { src: 'primary', o: p.offcut_from },
      { src: 'secondary', o: (p.secondary_paper || {}).offcut_from },
      { src: 'third', o: (p.third_paper || {}).offcut_from },
    ];
    for (const r of papers) {
      if (!r.o || !r.o.job_id) continue;
      if (opts.queueId) { if (Number(r.o.queue_id) !== Number(opts.queueId)) continue; }
      else if (opts.sourceJobId) { if (!r.o.coming || Number(r.o.job_id) !== Number(opts.sourceJobId)) continue; }
      else continue;
      out.push({ j, src: r.src });
    }
  }
  return out;
}
function oqAssignedHtml(list) {
  if (!list || !list.length) return '';
  const LABEL = { primary: '', secondary: ' · 2nd paper', third: ' · 3rd paper' };
  const bits = list.map(x => `<a onclick="closeModal(); openEdit(${x.j.id})" style="cursor:pointer;text-decoration:underline;font-weight:700;">E-${x.j.id}</a> ${esc(x.j.name || '')}${LABEL[x.src] || ''}`);
  return `<div style="margin-top:4px;padding:3px 7px;border-radius:7px;background:#dbeafe;color:#1e3a8a;font-size:11px;border:1px solid #93c5fd;"><b>Picked onto:</b> ${bits.join(' · ')}</div>`;
}
function syncOffcutQueueBtns() {
  const n = offcutQueuePending().length + offcutComingRows().length, show = canSeeOffcutQueue();
  for (const [b, c] of [['jobs-offcut-queue-btn', 'jobs-oq-n'], ['inv-offcut-queue-btn', 'inv-oq-n']]) {
    const btn = document.getElementById(b);
    if (!btn) continue;
    btn.style.display = show ? '' : 'none';
    const cnt = document.getElementById(c);
    if (cnt) { cnt.textContent = n; cnt.style.display = n ? '' : 'none'; }
  }
}
function oqFind(id) { return (offcutQueue || []).find(q => q && q.id === id) || null; }
function oqPaper(q) { return [q.paper_type, q.size, q.gsm ? q.gsm + 'gsm' : ''].filter(Boolean).join(' ') + (q.brand ? ' · ' + q.brand : ''); }
function oqUnit(q) { return q.unit_label || packetUnitLabel(q.paper_type).toLowerCase(); }
function oqPkts(q, sheets) {
  const v = (Number(sheets) || 0) / (q.ps || packetSize(q.paper_type));
  return (Number.isInteger(v) ? String(v) : String(+v.toFixed(2))) + ' ' + oqUnit(q);
}
function oqTag(q) {
  return q.kind === 'offcut'
    ? '<span style="display:inline-block;padding:1px 7px;border-radius:9px;background:#cffafe;color:#0e7490;border:1px solid #67e8f9;font-size:10.5px;font-weight:800;letter-spacing:.03em;white-space:nowrap;">OFFCUT</span>'
    : '<span style="display:inline-block;padding:1px 7px;border-radius:9px;background:#f3f4f6;color:#374151;border:1px solid #d1d5db;font-size:10.5px;font-weight:800;letter-spacing:.03em;white-space:nowrap;">&#8630; RETURN</span>';
}
const OQ_ORIGIN = { cut: 'cut off the job card', 'topup-cut': 'cut off a top-up', 'over-issue': 'over-issued', 'old-paper': 'old paper' };
let _oqShowAll = false;
async function openOffcutQueue(showAll) {
  if (showAll !== undefined) _oqShowAll = !!showAll;
  let list;
  try { list = await api('GET', '/api/offcut-queue' + (_oqShowAll ? '?status=all' : '')); } catch (e) { notify('Error: ' + e.message); return; }
  offcutQueue = list.filter(q => q.status === 'pending');
  syncOffcutQueueBtns();
  const td = 'padding:7px 8px;border-bottom:1px solid var(--border);vertical-align:top;';
  const th = 'text-align:left;padding:6px 8px;border-bottom:2px solid var(--border);';
  const rows = list.map(q => {
    const waiting = q.status === 'pending' && q.remaining > 0;
    const moved = (Array.isArray(q.moves) ? q.moves : []).filter(m => m && !m.undone_at)
      .map(m => m.type === 'job' ? `${oqPkts(q, m.sheets)} to E-${m.job_id}` : `${oqPkts(q, m.sheets)} into the store`).join(' · ');
    const acts = waiting ? [
      canAcceptOffcutQueue() ? `<button class="btn btn-sm bf-stockin" style="font-weight:700;" onclick="oqAcceptForm(${q.id})" title="${q.kind === 'offcut' ? 'Into stock tagged OFFCUT - the Returns report' : 'Back into the paper it was issued from - the Returns report'}">Accept</button>` : '',
      canIssueOffcutQueue() ? `<button class="btn btn-sm" style="${OFFCUT_BTN_STYLE}" onclick="oqIssueForm(${q.id})" title="Give it to another job whose paper is this paper and size">Issue to job</button>` : '',
      isSuperAdmin() ? `<button class="btn btn-sm btn-danger" onclick="oqRemove(${q.id})" title="Super Admin: take it off with no stock (thrown away, or sent by mistake)">&#10005;</button>` : '',
    ].join(' ') : `<span style="font-size:11.5px;color:var(--text2);">${q.status === 'cancelled' ? 'Taken off' : 'Done'}</span>`;
    const assigned = oqAssignedHtml(oqAssignedRows({ queueId: q.id }));
    return `<tr${waiting ? '' : ' style="opacity:.6;"'}>
      <td style="${td}">${oqTag(q)}<div style="font-size:11px;color:var(--text2);margin-top:3px;">${esc(OQ_ORIGIN[q.origin] || q.origin)}</div></td>
      <td style="${td}"><a onclick="closeModal(); openEdit(${q.job_id})" style="font-weight:700;cursor:pointer;text-decoration:underline;">E-${q.job_id}</a> ${esc(q.job_name || '')}<div style="font-size:11px;color:var(--text2);">${esc(q.job_client || '')}</div></td>
      <td style="${td}"><b>${esc(oqPaper(q))}</b>${q.cut_from_size ? `<div style="font-size:11px;color:var(--text2);">cut from ${esc(q.cut_from_size)}</div>` : ''}${q.notes ? `<div style="font-size:11px;color:var(--text2);">${esc(q.notes)}</div>` : ''}${assigned}</td>
      <td style="${td}text-align:right;white-space:nowrap;"><b>${oqPkts(q, q.remaining)}</b><div style="font-size:11px;color:var(--text2);">${Number(q.remaining).toLocaleString()} sheets${q.remaining !== q.sheets ? ` of ${Number(q.sheets).toLocaleString()}` : ''}</div>${moved ? `<div style="font-size:11px;color:#166534;">${esc(moved)}</div>` : ''}</td>
      <td style="${td}white-space:nowrap;font-size:12px;">${esc(fmtDMYT12(q.created_at))}<div style="font-size:11px;color:var(--text2);">${esc(q.created_by || '')}</div></td>
      <td style="${td}text-align:right;white-space:nowrap;">${acts}</td></tr>`;
  }).join('') + offcutComingRows().map(c => {
      const comingAssigned = oqAssignedHtml(oqAssignedRows({ sourceJobId: c.job_id }));
      return `<tr>
      <td style="${td}">${OQ_COMING_TAG}<div style="font-size:11px;color:#b91c1c;margin-top:3px;">not issued yet</div></td>
      <td style="${td}"><a onclick="closeModal(); openEdit(${c.job_id})" style="font-weight:700;cursor:pointer;text-decoration:underline;">E-${c.job_id}</a> ${esc(c.job_name)}<div style="font-size:11px;color:var(--text2);">${esc(c.job_client)}</div></td>
      <td style="${td}"><b>${esc(oqPaper(c))}</b><div style="font-size:11px;color:var(--text2);">cut ${esc(c.cut_from_size || '')} to ${esc(c.cut_size)}${c.source !== 'primary' ? ` (${c.source === 'secondary' ? '2nd' : '3rd'} paper)` : ''}</div>${comingAssigned}</td>
      <td style="${td}text-align:right;white-space:nowrap;color:#b91c1c;"><b>${oqPkts(c, c.remaining)}</b><div style="font-size:11px;">${Number(c.remaining).toLocaleString()} sheets</div></td>
      <td style="${td}font-size:12px;color:var(--text2);">-</td>
      <td style="${td}text-align:right;font-size:11.5px;color:#b91c1c;max-width:220px;">Joins the queue when E-${c.job_id} is issued. Put this paper on another job card now; give it from E-${c.job_id} after the issue.</td></tr>`;
    }).join('');
  const comingN = offcutComingRows().length;
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()" style="max-width:1100px !important;">
    <h2 style="margin-bottom:4px;">Offcut / Returns queue</h2>
    <label class="whole-toggle tg tg-red ${_oqShowAll ? 'is-on' : ''}" style="margin-bottom:8px;"><input class="jr-mil-toggle-input" type="checkbox" ${_oqShowAll ? 'checked' : ''} onchange="openOffcutQueue(this.checked)"><span class="whole-toggle-text">Show done and taken off too (last 90 days)</span></label>
    ${(list.length || comingN) ? `<div class="table-box"><table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="color:var(--text2);font-size:11px;text-transform:uppercase;letter-spacing:.03em;">
        <th style="${th}">Type</th><th style="${th}">From job</th><th style="${th}">Paper</th><th style="${th}text-align:right;">Waiting</th><th style="${th}">Sent</th><th style="${th}"></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : '<div class="empty">Nothing waits in the Offcut / Returns queue.</div>'}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
}
function oqAcceptForm(id) {
  const q = oqFind(id);
  if (!q) return;
  const ps = q.ps || packetSize(q.paper_type);
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>&#10003; Accept into the store</h2>
    <div style="margin-bottom:8px;">${oqTag(q)} <b>${esc(oqPaper(q))}</b> from <b>E-${q.job_id}</b> ${esc(q.job_name || '')} &middot; ${oqPkts(q, q.remaining)} waiting</div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:10px;">${q.kind === 'offcut' ? 'Goes into its paper tagged OFFCUT - in the Returns report, not Stock In.' : 'Goes back into the paper it was issued from - in the Returns report, not Stock In.'}</div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">${esc(oqUnit(q))} to accept</label><input type="number" id="oq-pkts" min="0" step="any" value="${+(q.remaining / ps).toFixed(2)}"></div>
      <div class="form-group"><label class="form-label">Challan No.</label><input type="text" id="oq-challan" value="${esc(q.challan_no || '')}" placeholder="optional"></div>
    </div>
    <div class="modal-actions"><button class="btn" onclick="openOffcutQueue()">Back</button><button class="btn bf-stockin" onclick="oqAccept(${q.id})">Accept</button></div>
  </div>`);
}
async function oqAccept(id) {
  const packets = (document.getElementById('oq-pkts') || {}).value;
  const challan_no = (document.getElementById('oq-challan') || {}).value || '';
  showSaving(true);
  try {
    const r = await api('POST', `/api/offcut-queue/${id}/accept`, { packets, challan_no });
    notify('Accepted into the store' + (r && r.left > 0 ? ' - the rest still waits' : ''));
    await loadInventory();
    await openOffcutQueue();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function oqRemove(id) {
  const q = oqFind(id);
  if (!q) return;
  const reason = await promptDialog({ title: 'Take it off the queue?', message: `${oqPkts(q, q.remaining)} of ${oqPaper(q)} from E-${q.job_id} - nothing goes into stock. Why?`, placeholder: 'e.g. thrown away, sent by mistake', confirmText: 'Take off' });
  if (reason === null) return;
  try {
    await api('POST', `/api/offcut-queue/${id}/remove`, { reason });
    notify('Taken off the queue');
    await openOffcutQueue();
  } catch (e) { notify('Error: ' + e.message); }
}
// The job's papers that still need stock and match a queued row (same paper, size and gsm; not a legacy offcut item).
function offcutQueueMatches(j) {
  if (!j || j.deleted_at || !canIssueOffcutQueue() || (j.stage_index || 0) >= STAGES.length - 1) return [];
  const p = j.particulars || {};
  const papers = [
    { source: 'primary', id: j.inventory_item_id, need: (j.issuance_status === 'pending' || ctpAwaitingStock(j) || isPartialIssuance(j)) ? jobStockNeedSheets(j) : 0 },
    { source: 'secondary', id: (p.secondary_paper || {}).inventory_item_id, need: secondaryPendingSheets(j, 'secondary_paper') },
    { source: 'third', id: (p.third_paper || {}).inventory_item_id, need: secondaryPendingSheets(j, 'third_paper') },
  ];
  const out = [];
  for (const pp of papers) {
    if (!pp.id || !(pp.need > 0)) continue;
    const it = inventoryAll.find(i => i.id === Number(pp.id));
    if (!it || it.is_offcut) continue;
    for (const q of offcutQueuePending()) {
      if (oqNorm(q.paper_type) === oqNorm(it.paper_type) && oqNorm(q.size) === oqNorm(it.size) && oqNorm(q.gsm) === oqNorm(it.gsm)) out.push({ q, source: pp.source, need: pp.need });
    }
  }
  return out;
}
// Issue Offcut Stock on the job the offcut / sent-back paper CAME FROM (owner, 2026-12-11): the PM opens that job and
// gives what waits to another job - the window lists the jobs whose paper is this paper and still need stock.
function offcutQueueJobRows(j) { return (j && !j.deleted_at && canIssueOffcutQueue()) ? offcutQueuePending().filter(q => Number(q.job_id) === Number(j.id)) : []; }
function offcutQueueJobBtnHtml(j) {
  const rows = offcutQueueJobRows(j);
  if (!rows.length) return '';
  const sameUnit = rows.every(r => oqUnit(r) === oqUnit(rows[0]));
  const amt = sameUnit ? oqPkts(rows[0], rows.reduce((a, r) => a + r.remaining, 0)) : rows.length + ' rows';
  return `<button class="btn btn-sm ceo-hide" style="${OFFCUT_BTN_STYLE}" onclick="event.stopPropagation(); openOffcutIssueForJob(${j.id})" title="Offcut / sent-back paper of this job waits in the Offcut queue - issue it to another job (or the store accepts it)">Issue Offcut Stock (${amt})</button>`;
}
function openOffcutIssueForJob(jobId) {
  const j = (jobs || []).find(x => x && x.id === jobId);
  const rows = offcutQueueJobRows(j);
  if (!rows.length) { notify('Nothing of this job waits in the Offcut queue'); return; }
  if (rows.length === 1) { oqIssueForm(rows[0].id, null, '', true); return; }
  const td = 'padding:7px 8px;border-bottom:1px solid var(--border);';
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2>Issue Offcut Stock &middot; from E-${jobId}</h2>
    <div style="font-size:12px;color:var(--text2);margin-bottom:10px;">${esc(j.name || '')} - its paper waiting in the Offcut queue. Pick one to give to another job.</div>
    <table style="width:100%;border-collapse:collapse;font-size:13px;"><tbody>${rows.map(q => `<tr>
      <td style="${td}">${oqTag(q)}<div style="font-size:11px;color:var(--text2);margin-top:3px;">${esc(OQ_ORIGIN[q.origin] || q.origin)}</div></td>
      <td style="${td}"><b>${esc(oqPaper(q))}</b>${q.notes ? `<div style="font-size:11px;color:var(--text2);">${esc(q.notes)}</div>` : ''}</td>
      <td style="${td}text-align:right;white-space:nowrap;font-weight:700;">${oqPkts(q, q.remaining)}</td>
      <td style="${td}text-align:right;"><button class="btn btn-sm" style="${OFFCUT_BTN_STYLE}" onclick="oqIssueForm(${q.id}, null, '', true)">Issue to job</button></td></tr>`).join('')}</tbody></table>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
}
// The jobs this row can go to: its paper and size, still needing stock (not the job it came from).
function oqTargetJobs(q) {
  const out = [];
  for (const j of (jobs || [])) {
    if (!j || Number(j.id) === Number(q.job_id)) continue;
    const m = offcutQueueMatches(j).find(x => x.q.id === q.id);
    if (m) out.push({ j, source: m.source, need: m.need });
  }
  return out.sort((a, b) => a.j.id - b.j.id).slice(0, 12);
}
function oqPickTarget(jobId, source, pkts) {
  const jb = document.getElementById('oq-job'), sc = document.getElementById('oq-src'), pk = document.getElementById('oq-pkts');
  if (jb) jb.value = jobId;
  if (sc) sc.value = source || '';
  if (pk) pk.value = pkts;
  document.querySelectorAll('.oq-target').forEach(b => b.classList.toggle('btn-primary', Number(b.dataset.job) === Number(jobId)));
}
function oqIssueForm(id, jobId, source, fromTile) {
  const q = oqFind(id);
  if (!q) return;
  const ps = q.ps || packetSize(q.paper_type);
  const j = jobId ? (jobs || []).find(x => x && x.id === jobId) : null;
  const match = j ? offcutQueueMatches(j).find(x => x.q.id === id && x.source === source) : null;
  const sheets = match ? Math.min(q.remaining, match.need) : q.remaining;
  const targets = j ? [] : oqTargetJobs(q);
  const back = (jobId || fromTile) ? 'closeModal()' : 'openOffcutQueue()';
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Issue Offcut Stock</h2>
    <div style="margin-bottom:8px;">${oqTag(q)} <b>${esc(oqPaper(q))}</b> from <b>E-${q.job_id}</b> ${esc(q.job_name || '')} &middot; ${oqPkts(q, q.remaining)} waiting</div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:10px;">It goes into stock (Returns${q.kind === 'offcut' ? ', tagged OFFCUT' : ''}) and straight out to the job you enter (Stock Out). Any job: if its paper is not this one yet, its job card opens with this paper filled in (its paper when not issued yet, its 2nd paper when issued) - press Save Changes and it is issued.</div>
    ${j ? '' : `<div style="margin-bottom:10px;"><div class="form-label" style="margin-bottom:4px;">Jobs that need this paper</div>${targets.length
      ? `<div style="display:flex;flex-wrap:wrap;gap:6px;">${targets.map(t => `<button type="button" class="btn btn-sm oq-target" data-job="${t.j.id}" onclick="oqPickTarget(${t.j.id}, '${t.source}', ${+(Math.min(q.remaining, t.need) / ps).toFixed(2)})" title="${esc(t.j.name || '')}">E-${t.j.id} ${esc(String(t.j.name || '').slice(0, 24))}${t.source !== 'primary' ? ` (${t.source === 'secondary' ? '2nd' : '3rd'} paper)` : ''} &middot; needs ${oqPkts(q, t.need)}</button>`).join('')}</div>`
      : '<div style="font-size:12px;color:var(--text2);">No job with this paper and size is waiting for stock - enter any job number below.</div>'}</div>`}
    <input type="hidden" id="oq-src" value="${esc(source || '')}">
    <div class="form-row">
      <div class="form-group"><label class="form-label">Job No.</label>${j
        ? `<input type="text" id="oq-job" value="${jobId}" readonly style="background:var(--bg2);"><div style="font-size:11px;color:var(--text2);margin-top:3px;">${esc(j.name || '')}${match ? ` &middot; needs ${oqPkts(q, match.need)}` : ''}</div>`
        : `<input type="text" id="oq-job" placeholder="e.g. 1234" inputmode="numeric" oninput="document.getElementById('oq-src').value=''">`}</div>
      <div class="form-group"><label class="form-label">${esc(oqUnit(q))}</label><input type="number" id="oq-pkts" min="0" step="any" value="${+(sheets / ps).toFixed(2)}"></div>
    </div>
    <div class="form-group"><label class="form-label">Challan No.</label><input type="text" id="oq-challan" value="${esc(q.challan_no || '')}" placeholder="optional"></div>
    <div class="modal-actions"><button class="btn" onclick="${back}">${(jobId || fromTile) ? 'Cancel' : 'Back'}</button><button class="btn btn-primary" style="${OFFCUT_BTN_STYLE}" onclick="oqIssue(${q.id}, (document.getElementById('oq-src') || {}).value || '')">Issue</button></div>
  </div>`);
}
async function oqIssue(id, source) {
  const job_id = parseInt(String((document.getElementById('oq-job') || {}).value || '').replace(/^\s*E-?\s*/i, ''), 10);
  if (!(job_id > 0)) { notify('Enter the job number'); return; }
  const packets = (document.getElementById('oq-pkts') || {}).value;
  const challan_no = (document.getElementById('oq-challan') || {}).value || '';
  // A job whose paper is not this paper yet (or is issued already) → its job card with the paper filled in.
  const tj = (jobs || []).find(x => x && x.id === job_id);
  if (tj && !offcutQueueMatches(tj).some(m => m.q.id === id && (!source || m.source === source))) { await oqPlanIntoJob(id, job_id, packets); return; }
  showSaving(true);
  try {
    const r = await api('POST', `/api/offcut-queue/${id}/issue`, { job_id, packets, challan_no, ...(source ? { source } : {}) });
    if (r && r.job) { const k = (jobs || []).findIndex(x => x && x.id === r.job.id); if (k >= 0) jobs[k] = r.job; }
    closeModal();
    notify(`Offcut issued to E-${job_id}` + (r && r.left > 0 ? ' - the rest still waits in the queue' : ''));
    await Promise.all([loadInventory(), loadOffcutQueue()]);
    render();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
function cardIssueStockBtn(j) {
  const invIt   = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  // Pooled across the paper group — see the matching comment in jobStockBadge.
  const have    = invIt ? paperGroupMembers(invIt).reduce((a, x) => a + (x.current_balance || 0), 0) : 0;
  const need    = jobStockNeedSheets(j);
  const enough  = !need || (invIt && have >= need);
  // Three states once stock isn't 'enough':
  //   - On-hand = 0 → Out of Stock (red).
  //   - 0 < on-hand < need → Low Stock (yellow).
  //   - >= need → Issue Stock (green, the 'enough' branch).
  const isOut   = !enough && have <= 0;
  const isLow   = !enough && have > 0;
  const shortBy = enough ? 0 : (need - have);
  const cls     = enough ? 'btn-success' : (isOut ? 'btn-waiting' : 'btn-low-stock');
  const tip     = enough
    ? 'Issue stock and start this job'
    : (invIt
        ? `Stock short by ${shortBy.toLocaleString()} sheets (have ${have.toLocaleString()}, need ${need.toLocaleString()}). Will turn green when stock arrives.`
        : 'No paper picked yet — open Edit to link an inventory item.');
  const label   = enough ? 'Issue Stock' : (isOut ? 'Out of Stock' : 'Low Stock');
  // Offcut-based jobs: hidden from store keeper (only admin / PM can
  // issue), and rendered in yellow so the row visually flags that it's
  // pulling from the offcut ledger rather than fresh stock.
  const offcut = isOffcutJob(j);
  if (offcut && !canIssueOffcutStock()) return '';
  const offcutStyle = offcut
    ? ` style="${OFFCUT_BTN_STYLE}"`
    : '';
  return `<button class="btn btn-sm ${offcut ? '' : cls}"${offcutStyle} data-acc="${offcut ? 'inv_btn_offcut_issuance' : 'inv_btn_stock_out'}" onclick="issueStock(${j.id})" title="${esc(tip)}">${label}</button>`;
}

function renderJobCard(j, opts) {
  // clientPreview mode: strip every write button + make ribbon dots
  // non-clickable. Used by the real client portal AND the admin's
  // Client View tab so the two never drift.
  const clientPreview = !!(opts && opts.clientPreview);
  const isGroupTile   = !!(opts && opts.isGroupTile);
  // Client-view API projection may be running an older build that
  // omits particulars / deliveries. When the ADMIN is previewing (they
  // have the full jobs cache), backfill those fields from the admin
  // job so the client tile computes partial-ready / partial-delivered
  // exactly the same way the admin tile does. Real client portal users
  // don't have the jobs cache; they rely on the server response.
  if (clientPreview && typeof jobs !== 'undefined' && Array.isArray(jobs)) {
    const full = jobs.find(x => x && x.id === j.id);
    if (full && full !== j) {
      j = Object.assign({}, j, {
        particulars: (j.particulars && Object.keys(j.particulars).length) ? j.particulars : full.particulars,
        deliveries:  (Array.isArray(j.deliveries) && j.deliveries.length) ? j.deliveries : (full.deliveries || j.deliveries),
        delqty:      j.delqty || full.delqty,
      });
    }
  }
  const si = j.stage_index || 0;
  const done = isDone(j), blocked = isBlocked(j);
  const pending = j.issuance_status === 'pending';
  const partial = isPartialIssuance(j);
  const isNew = isNewJob(j);
  const isCtp = isCtpQueue(j);
  const priNorm = normalizePriority(j.priority);
  const pc = priNorm === 'Urgent' ? 'p-urgent' : 'p-normal';

  // Delivered / partial-delivery quantity shown on the top badge. Same
  // running-total helper both cases use: sum of deliveries[].cartons,
  // falling back to legacy delqty so jobs whose delivered qty was typed
  // straight on the job card still surface a number.
  const bookedCartons = parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) || 0;
  const shippedFromLedger = totalDeliveredCartons(j);
  const shippedFromLegacy = parseFloat(String(j.delqty || '').replace(/[^0-9.\-]/g, '')) || 0;
  // For fully-Delivered jobs (stage 7), the authoritative shipped total
  // is delqty — some legacy backfilled ledger entries carry stale
  // cartons values (a earlier pieces/cartons integer-division bug), so
  // trusting the ledger there would show e.g. "Delivered — 1 cartons"
  // on a 53,550-piece job. Everywhere else the ledger is the source of
  // truth and legacy delqty is the fallback.
  const shippedCartons = (j && j.stage_index === 7)
    ? (shippedFromLegacy || shippedFromLedger)
    : (shippedFromLedger || shippedFromLegacy);
  const remainingCartons = bookedCartons ? Math.max(0, bookedCartons - shippedCartons) : 0;

  // Partial-delivery prominence: when the job has shipped some but not
  // all cartons, the top badge becomes an amber PARTIAL pill (with the
  // remaining cartons) — REPLACING the plain "Ready to Deliver" pill so
  // it's obvious at a glance in both the admin queue and the client tile.
  const partialDelv = isPartialDelivery(j);
  const milLeft = isMilStockLeft(j);   // the same DELIVERED / READY chips, without the sign
  const partialPill = partialDelv || milLeft
    // No PO Qty (MIL sub jobs, E-797): the same DELIVERED / READY chips - the Unit Carton Qty stands in for it.
    // The PARTIAL DELIVERED sign leads them (owner, 2026-11-25).
    ? (partialDelv ? partialDeliveredSignHtml(j) + ' ' : '') + partialSegmentsHtml(j, bookedCartons || (parseFloat(String(j.cartonqty || '').replace(/[^0-9.-]/g, '')) || 0), shippedCartons)
    : '';
  // Partial-ready: Pasting operator saved some cartons but hasn't
  // moved the job to Ready yet. Stacked ALONGSIDE the current stage
  // badge — the job is still at Pasting, but the yellow chip flags
  // "N cartons ready to deliver now". Suppressed once a real shipment
  // is on the books (partial delivery takes precedence).
  const partialReady = isPartialReady(j) && !partialDelv && !milLeft;
  const partialReadyBadge = partialReady
    ? ` <span class="badge" style="background:#16a34a;color:#fff;font-weight:800;letter-spacing:0.04em;white-space:nowrap;">READY - ${earlyReadyTotal(j).toLocaleString()}</span>`
    : '';
  // Companion IN PROCESS chip — whatever's booked minus what QC/Pasting
  // has already flagged ready. Without this, a partial-ready job showed
  // "READY - 73,600" with no visible account of the other 215,400 still
  // in production, unlike the DELIVERED/READY/IN PROCESS three-way split
  // partialSegmentsHtml() shows once a real shipment starts.
  const partialInProcess = partialReady ? Math.max(0, bookedCartons - earlyReadyTotal(j) - shippedCartons) : 0;
  const partialInProcessBadge = partialInProcess > 0
    ? ` <span class="badge" style="background:#2563eb;color:#fff;font-weight:800;letter-spacing:0.04em;white-space:nowrap;">IN PROCESS - ${partialInProcess.toLocaleString()}</span>`
    : '';

  // Fully-delivered badge carries the shipped qty too, so at a glance
  // the user sees "how much went out" without opening the card.
  const deliveredLabel = shippedCartons
    ? `Delivered — ${shippedCartons.toLocaleString()} cartons`
    : 'Delivered';

  const readyTotalForBadge = si === 6 ? readyCartonsTotal(j) : 0;
  const readyLabel = readyTotalForBadge > 0
    ? `READY TO DELIVER - ${readyTotalForBadge.toLocaleString()}`
    : 'READY TO DELIVER';
  const badge0 = partialDelv || milLeft ? partialPill :
    isNew ? `<span class="badge badge-new">New Job</span>` :
    isCtp ? `<span class="badge badge-ctp">CTP</span>${ctpAwaitingStock(j) ? ' <span class="badge badge-pending">⏳ Pending Stock</span>' : ''}` :
    pending ? `<span class="badge badge-pending">⏳ Pending Stock</span>` :
    done ? `<span class="badge" style="background:var(--bf-delivered);color:var(--bf-delivered-text);font-weight:800;letter-spacing:0.04em;white-space:nowrap;">DELIVERED${shippedCartons ? ' - ' + shippedCartons.toLocaleString() : ''}</span>` :
    blocked ? `<span class="badge badge-blocked">Blocked</span>` :
    si === 0 && !j.stages?.[0] ? `<span class="badge badge-new">New</span>` :
    si === 6 ? `<span class="badge" style="background:#16a34a;color:#fff;font-weight:800;letter-spacing:0.04em;white-space:nowrap;">${readyLabel}</span>` :
    (clientPreview
      ? `<span class="badge badge-active">${esc((STAGES[si] || '').toUpperCase())}</span>`
      : `<span class="badge badge-active">Stage ${si+1}/${STAGES.length}</span>`);
  const partialBadge = (!clientPreview && partial)
    ? ` <span class="badge badge-more-stock">Stock Requested</span>`
    : '';
  const topupBadge = (!clientPreview && hasPendingPacketTopup(j))
    ? ` <span class="badge badge-extra-stock">Extra Stock Required</span>`
    : '';
  const badge = badge0 + partialBadge + topupBadge + partialReadyBadge + partialInProcessBadge;

  // Progress ribbon — 8 clickable dots, same moveToStage behavior as the
  // compact pills. done = filled, current = pulsing ring, future = muted.
  // Hide for New Jobs AND CTP-queue jobs — neither has entered the paper
  // pipeline yet, so clicking a stage would be confusing.
  const pending__ = (j.issuance_status === 'pending');
  const issued__  = (j.issuance_status === 'issued');
  const stockDotCls = (issued__ || (si > 1)) ? 'rib-done'
                    : (pending__ ? 'rib-current' : 'rib-future');
  // rib-dot compact strip for internal Track view. clientPreview mode
  // renders pipeline pills below instead (better read at a glance).
  // New Jobs and CTP jobs too (owner, 2026-12-22), with the New and Design dots in front.
  const preProd__ = isNew || isCtp;
  const ribbon = clientPreview ? '' : preStageDotsHtml(j) + STAGES.map((s, i) => {
    let cls = 'rib-future';
    const st = j.stages?.[i]?.status;
    if (isNew) cls = 'rib-future';
    else if (st === 'done') cls = 'rib-done';
    else if (i === si && !done && !(pending__ && i === 1)) cls = blocked ? 'rib-blocked' : 'rib-current';
    // Delivered dot (last stage) shows a half-blue "in progress" fill
    // while any partial delivery is on the books — one glance tells the
    // floor "shipping has started but isn't finished".
    if (i === STAGES.length - 1 && partialDelv) cls = 'rib-partial';
    // Same treatment on the Ready dot when the Pasting operator has
    // recorded some cartons but hasn't advanced the job — half of the
    // stock is ready to ship even though we're still officially at
    // Pasting.
    const readyIdx = STAGES.indexOf('Ready to Deliver');
    if (i === readyIdx && partialReady && cls === 'rib-future') cls = 'rib-partial-ready';
    if (i === readyIdx && si === 6 && cls === 'rib-current') cls = 'rib-done';
    const readyIdxR = STAGES.indexOf('Ready to Deliver');
    const handler = (i === 0 && isNew) ? `processJobToCtp(${j.id}, 'ctp')`
      : (i === 0 && isCtp) ? `stagePillNotYet(${j.id})`
      : (i > 0 && preProd__) ? `stagePillNotYet(${j.id})`
      : (i === STAGES.length - 1)
      ? `moveToDeliveredAndEdit(${j.id})`
      : (i === readyIdxR ? `moveToReadyAndEdit(${j.id})` : `moveToStage(${j.id},${i})`);
    const dot = `<button class="rib-dot ${cls}" title="${i === 0 && isNew ? 'CTP - Process to CTP' : (i === 0 && isCtp ? 'CTP (here now)' : 'Move to ' + esc(s))}" onclick="${handler}"></button>`;
    if (i === 1) {
      const stockDot = `<button class="rib-dot ${stockDotCls}" title="${isCtp ? 'Process to Printing (Pending Stock)' : 'Send to Pending Stock'}" onclick="${isCtp ? `processJobFromCtp(${j.id})` : isNew ? `stagePillNotYet(${j.id})` : `moveJobToPendingStock(${j.id})`}"></button>`;
      return stockDot + dot;
    }
    return dot;
  }).join('');
  // Client-preview pipeline — pill-style, same look as the compact view
  // (CTP · Stock · Print · Coat · ...). Non-clickable for clients.
  const clientPipeline = (clientPreview && !isNew && !isCtp)
    ? STAGES.map((s, i) => {
        let cls = 's-pending';
        const st = j.stages?.[i]?.status;
        if (st === 'done') cls = 's-done';
        else if (i === si && !done && !(pending__ && i === 1)) cls = blocked ? 's-blocked' : 's-active';
        // Match the ribbon dot behaviour: half-blue Delivered pill on
        // partial deliveries so clients get the same in-progress cue.
        if (i === STAGES.length - 1 && partialDelv) cls = 's-partial';
        // Partial-ready: same half-blue on the Ready pill when some
        // pasted cartons are on the shelf but the job is still at
        // Pasting.
        const readyIdxC = STAGES.indexOf('Ready to Deliver');
        if (i === readyIdxC && partialReady && cls === 's-pending') cls = 's-partial-ready';
        if (i === readyIdxC && si === 6 && cls === 's-active') cls = 's-done';
        const pill = `<span class="stage-pill ${cls}" title="${esc(s)}" style="cursor:default;">${SHORT[i]}</span>`;
        if (i === 1) {
          let psCls = 's-pending';
          if (issued__ || (si > 1)) psCls = 's-done';
          else if (pending__) psCls = 's-active';
          const psPill = `<span class="arrow">›</span><span class="stage-pill ${psCls}" title="Pending Stock" style="cursor:default;">Stock</span>`;
          return `${psPill}<span class="arrow">›</span>${pill}`;
        }
        return `${i>0?'<span class="arrow">›</span>':''}${pill}`;
      }).join('')
    : '';

  // The machine vignette reflects the current stage (or the pending pre-state).
  // If the job is mid-partial-delivery the label switches to "Partial
  // Delivery" so the icon area agrees with the amber PARTIAL badge above.
  const stageLabel = blocked ? 'Blocked'
    : isNew ? 'New Job' : pending ? 'Awaiting Stock'
    : (partialDelv ? 'Partial Delivery' : STAGES[si]);
  const machine = `
    <div class="stage-machine">
      ${stageMachineSVG(si, { pending, clientPreview, isNew, blocked, enhancedAnimations: true })}
      <div class="sm-label">${esc(stageLabel)}</div>
    </div>`;

  // Tracking-only view — machine and deadline are the only facts the floor
  // needs while a job is in flight. Everything else (PO, Size, Sheets,
  // Coatings, cut size) lives on the printed job card and the Edit form.
  const invItemT = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  const primaryLabel = j.paper || (invItemT ? invItemT.paper_type : '');
  // Secondary paper (if the PM ticked "Add 2nd paper" on the job form)
  // shows next to the primary as "primary | secondary". Offcut side is
  // underlined in offcut blue so it's obvious which side is offcut.
  const secRef = (j.particulars || {}).secondary_paper || null;
  const secItemT = (secRef && secRef.inventory_item_id) ? inventoryAll.find(i => i.id === secRef.inventory_item_id) : null;
  const primaryIsOffcut = !!(invItemT && invItemT.is_offcut);
  const secondaryIsOffcut = !!(secItemT && secItemT.is_offcut);
  const offcutUnderline = clientPreview
    ? ''
    : 'text-decoration:underline;text-decoration-color:#1d4ed8;text-decoration-thickness:2px;text-underline-offset:2px;color:#1e3a8a;font-weight:700;';
  const primarySpan = primaryLabel
    ? (primaryIsOffcut ? `<span style="${offcutUnderline}">${esc(primaryLabel)}</span>` : esc(primaryLabel))
    : '';
  const secondaryLabel = secItemT ? paperGroupLabel(secItemT) : '';
  const secondarySpan = secondaryLabel
    ? (secondaryIsOffcut ? ` &#124; <span style="${offcutUnderline}">${esc(secondaryLabel)}</span>` : ` &#124; ${esc(secondaryLabel)}`)
    : '';
  const thirdRefT = (j.particulars || {}).third_paper || null;
  const thirdItemT = (thirdRefT && thirdRefT.inventory_item_id) ? inventoryAll.find(i => i.id === thirdRefT.inventory_item_id) : null;
  const thirdLabelT = thirdItemT ? paperGroupLabel(thirdItemT) : '';
  const thirdSpan = thirdLabelT
    ? (thirdItemT.is_offcut ? ` &#124; <span style="${offcutUnderline}">${esc(thirdLabelT)}</span>` : ` &#124; ${esc(thirdLabelT)}`)
    : '';
  const paperLabelT = primarySpan + secondarySpan + thirdSpan;
  // Client-facing facts row is a curated subset — clients see only the
  // job specs that concern their order (paper spec, coatings, PO
  // details, delivered qty, deadline). Internal fields like Machine,
  // Size/GSM, Sheets, Ups, Unit Carton, Code, Cut Size are not exposed.
  const coatingsStr = Array.isArray(j.coatings) ? j.coatings.filter(Boolean).join(', ') : '';
  // MIL-group member tile (not the aggregate group tile itself): PO Qty
  // and PO No. swap to the per-shipment shipped qty + PO number instead
  // of the job's own fields — see milTileShipmentFacts().
  const milShipFacts = (j.stock_group_name && !isGroupTile) ? milTileShipmentFacts(j) : null;
  const facts = clientPreview
    ? [
        // Job Card No. (E-<id>) is shown at the tile's top-left, so it's
        // intentionally omitted from the facts row. Code (jobcode) stays
        // in the facts row per user preference.
        j.jobcode ? `<span><b>Code</b> ${esc(j.jobcode)}</span>` : '',
        milShipFacts ? `<span><b>PO No.</b> ${milShipFacts.poLine}</span>` : (j.ref ? `<span><b>PO No.</b> ${esc(j.ref)}</span>` : ''),
        milShipFacts ? `<span><b>PO Qty</b> ${milShipFacts.qtyLine}</span>` : (j.qty ? `<span><b>${isGroupTile ? 'Mil' : 'PO'} Qty</b> ${esc(j.qty)}</span>` : ''),
        j.bno     ? `<span><b>Batch No.</b> ${esc(j.bno)}</span>` : '',
        coatingsStr ? `<span><b>Coatings</b> ${esc(coatingsStr)}</span>` : '',
        (() => {
          // Mirror the job card's 'Ready to Delivery Qty' row exactly:
          // delivered_cartons_qty.quantity + ' | ' + ready_packets_qty.quantity
          // (both may themselves be pipe-joined for multi-pass entries).
          // Falls back to pasted_cartons_qty (partial-ready case) and
          // finally to pasted_ready_cartons.
          const parts = j.particulars || {};
          const dc = parts.delivered_cartons_qty && String(parts.delivered_cartons_qty.quantity || '').trim();
          const rp = parts.ready_packets_qty     && String(parts.ready_packets_qty.quantity     || '').trim();
          const rtdJoined = rp ? `${dc || ''} | ${rp} Carton Shipper` : (dc || '');
          const pastedJoined = parts.pasted_cartons_qty && String(parts.pasted_cartons_qty.quantity || '').trim();
          // Not delqty (owner, 2026-11-20): the server keeps it as the DELIVERED total, so a partly delivered job with
          // no Ready qty written (MIL E-419 / E-420) showed its delivered cartons as "Ready to Delivery Qty".
          const readyQty = rtdJoined || pastedJoined || (j.pasted_ready_cartons > 0 ? String(j.pasted_ready_cartons) : '');
          return readyQty ? `<span><b>Ready to Delivery Qty</b> ${esc(readyQty)}</span>` : '';
        })(),
        j.dateissued ? `<span><b>Job Date</b> ${esc(fmtDMY(j.dateissued))}</span>` : '',
        poDateHtml(j),
        j.deadline ? `<span><b>Deadline</b> ${esc(fmtDMY(j.deadline))}${isDeadlinePassed(j) ? ' <span class="row-why">late</span>' : ''}</span>` : '',
        poDueHtml(j),
      ].filter(Boolean).join('')
    : [
        (() => { const rt = rateFactText(j); return rt ? `<span><b>Rate</b> ${rt}</span>` : ''; })(),
        paperLabelT ? `<span><b>Paper</b> ${paperLabelT}</span>` : '',
        j.machine  ? `<span><b>M/C</b> ${esc(j.machine)}</span>` : '',
        j.deadline ? `<span><b>Due</b> ${esc(fmtDMY(j.deadline))}${isDeadlinePassed(j) ? ' <span class="row-why">late</span>' : ''}</span>` : '',
        poDueHtml(j),
      ].filter(Boolean).join('');

  // Right-side stats column on the tile: Day on top, Yield below. Hidden
  // for clientPreview — internal production metrics, not client-facing.
  const daysStr   = clientPreview ? '—' : jobDaysInProduction(j);
  const yieldP    = clientPreview ? null : jobYieldParts(j);
  const sideStats = (daysStr !== '—' || yieldP) ? `
    <div class="tile-side-stats">
      ${daysStr !== '—' ? `<div class="tss-block"><div class="tss-lbl">Day</div><div class="tss-val"${isDeadlinePassed(j) ? ' style="color:#dc2626;"' : ''}>${esc(daysStr)}</div></div>` : ''}
      ${yieldP ? `<div class="tss-block"><div class="tss-lbl">Yield</div><div class="tss-val">${esc(yieldP.pct)}</div><div class="tss-formula">${esc(yieldP.formula)}</div></div>` : ''}
    </div>` : '';

  // Primary action: for a New Job, surface "Process to CTP"; for a
  // CTP-queue job, surface "Process to Printing" so PM can bump plates
  // through when they're done. Both live on the tile so the PM doesn't
  // have to dig into the ⋯ menu.
  const primary = clientPreview ? '' : ((isNew || isInDesign(j)) && newJobActionBtnHtml(j, 'btn btn-sm'))
    ? newJobActionBtnHtml(j, 'btn btn-sm')
    : (isCtp && !isInDesign(j) && seeBtn('job_btn_stage_moves'))
      ? `<button class="btn btn-sm bf-next" style="font-weight:700;" onclick="processJobFromCtp(${j.id})" title="Plates are done. Move this job to Printing / Pending Stock so the store keeper can issue paper.">Process to Printing</button>`
      : ((partialDelv || milLeft || canCloseUcPending(j)) && seeBtn('job_btn_stage_moves'))
        ? `<button class="btn btn-sm bf-delivery" style="font-weight:700;" onclick="finalizeAsDelivered(${j.id})" title="Close this job as Delivered without shipping the remaining cartons.">Finalize as Delivered</button>`
        : (canReopenDelivery(j) && seeBtn('job_btn_stage_moves'))
          ? `<button class="btn btn-sm bf-delivery" style="font-weight:700;" onclick="undoFinalizeDelivery(${j.id})" title="Send this job back to Partially Delivered so the remaining / Ready cartons can be shipped.">Back to Partial Delivery</button>`
          : '';
  const more = clientPreview ? '' : `
    <details class="job-more">
      <summary class="btn btn-sm" title="More actions">⋯</summary>
      <div class="job-more-menu">
        <button onclick="closeJobMore(this); openEdit(${j.id})">Edit / View</button>
        <button onclick="closeJobMore(this); openHistory(${j.id})">History</button>
        <button class="ceo-hide" onclick="closeJobMore(this); openDuplicateJob(${j.id})">Duplicate</button>
        ${seeBtn('job_btn_link') ? (j.linked_job_id
          ? `<button class="ceo-hide" onclick="closeJobMore(this); unlinkJob(${j.id})">Unlink (E-${j.linked_job_id})</button>`
          : `<button class="ceo-hide" onclick="closeJobMore(this); openLinkJobPicker(${j.id})">Link Job</button>`) : ''}
        ${(seeBtn('job_btn_link') && j.linked_job_id) ? `<button class="ceo-hide" onclick="closeJobMore(this); openLinkJobPicker(${j.id})">Add to Link Set</button>` : ''}
        ${seeBtn('job_btn_create_mil') && !clientPreview && !j.stock_group_name ? `<button class="ceo-hide" onclick="closeJobMore(this); openCreateGroupModal(${j.id})">Create Mil Job</button><button class="ceo-hide" onclick="closeJobMore(this); openAddToGroupModal(${j.id})">Add to Job Group</button>` : ''}
        ${seeBtn('job_btn_edit') && !clientPreview && j.stock_group_name ? `<button class="ceo-hide bf-delete" onclick="closeJobMore(this); removeJobFromGroup(${j.id},${jsStr(j.stock_group_name)})">Remove from Job Group</button>` : ''}
        ${canPrintJobCard() ? `<button onclick="closeJobMore(this); printJobCard(${j.id})" class="${(j.print_count || 0) > 0 ? 'is-printed' : ''}" title="${(j.print_count || 0) > 0 ? `Printed ${j.print_count} time${j.print_count===1?'':'s'}${j.last_printed_at?' · last '+fmtDMYT12(j.last_printed_at):''}` : 'Print job card'}">Print</button>` : ''}
        ${!done?`<button class="ceo-hide" onclick="closeJobMore(this); toggleBlock(${j.id})">${blocked?'Unblock':'Block'}</button>`:''}
        ${seeBtn('job_btn_delete')?`<button class="danger bf-delete" onclick="closeJobMore(this); deleteJob(${j.id})">Delete</button>`:''}
      </div>
    </details>`;
  // Edit / View is the most-used action when not pending — surface it directly.
  const updateBtn = (!clientPreview && !pending) ? `<button class="btn btn-sm" onclick="openEdit(${j.id})" title="Open the job card to view or edit its details. Stage advances by clicking the dots above.">Edit / View</button>` : '';

  // Batch-print select box — same logic as the compact view. Renders on
  // the New Jobs tab and the CTP tab, and only for users who can print job cards.
  const selBox = (!clientPreview && (((isNew && view === 'new') && (canPrintJobCard() || canStageForward())) || ((isCtp && view === 'ctp') && canPrintJobCard())))
    ? `<label class="job-select" title="Select this job for batch print / Process to CTP"><input type="checkbox" onclick="event.stopPropagation()" onchange="toggleJobSelect(${j.id}, this.checked)" ${selectedNewJobIds.has(j.id) ? 'checked' : ''}></label>`
    : '';
  // Blocked banner + red tint on the whole tile — clients need to see
  // that a job is blocked AND why. Reason comes from stages[si].notes,
  // which the server kept on the currently-blocked stage entry only.
  const blockReason = blocked ? (j.stages?.[si]?.notes || '').trim() : '';
  // Client-tile tint: red for blocked, green for delivered, greyed out
  // when hidden from client (admin controls only — since a hidden tile
  // wouldn't reach a real client anyway).
  const adminControls = !!(opts && opts.adminControls);
  const cvVisible = !adminControls || (j.client_visible !== false);
  let clientTintStyle = '';
  if (clientPreview) {
    if (blocked) {
      clientTintStyle = ' style="background:#fef2f2;border-color:#fecaca;border-left-color:#A32D2D;"';
    } else if (done) {
      clientTintStyle = ' style="background:#fff8ed;border-color:#fed7aa;border-left-color:#f59e0b;"';
    }
    if (adminControls && !cvVisible) {
      clientTintStyle = ' style="background:#f3f4f6;border-color:#e5e7eb;border-left-color:#9ca3af;opacity:0.7;"';
    }
  }
  const clientBlockedBanner = (clientPreview && blocked)
    ? `<div style="background:#fee2e2;color:#991b1b;border:1px solid #fecaca;border-radius:8px;padding:8px 12px;font-size:13px;font-weight:600;">
         Blocked${blockReason ? ` — ${esc(blockReason)}` : ''}
       </div>`
    : '';
  // Admin-only toggle in the client-preview tile so admin can flip
  // client_visible for the job without opening the full edit modal.
  // Hidden from real clients (they never see clientPreview + adminControls).
  const adminToggle = (clientPreview && adminControls)
    ? `<label class="cv-toggle" style="display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:var(--text2);cursor:pointer;margin-left:auto;text-transform:uppercase;letter-spacing:0.04em;">
         <input type="checkbox" ${cvVisible ? 'checked' : ''} onclick="event.stopPropagation()" onchange="toggleClientVisible(${j.id}, this.checked)" style="width:16px;height:16px;accent-color:#166534;cursor:pointer;">
         Show to client
       </label>`
    : '';
  // In the client-preview tile the job id sits at the top-left of the
  // very first row, opposite the SHOW TO CLIENT toggle at the right —
  // this keeps the identifier visible on skim and matches what the
  // owner asked for. The stage badge + urgent + shade chips still ride
  // in the row below.
  // Client tile: pin the 🔗 E-{partner} chip next to E-{id} at the top,
  // where there's already empty space. Leaving it in .tile-head added a
  // whole row of vertical clutter for what is really just an id-level
  // annotation ("this job shipped with that other job").
  const linkChipClient = clientPreview ? linkedJobBadgeHtml(j, true) : '';
  const clientTopRow = (clientPreview && adminToggle)
    ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
         <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap;">
           <span class="job-id" title="Job Card No.">E-${j.id}</span>${linkChipClient}
         </span>
         ${adminToggle}
       </div>`
    : (clientPreview
        ? `<div style="margin-bottom:4px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><span class="job-id" title="Job Card No.">E-${j.id}</span>${linkChipClient}</div>`
        : (adminToggle ? `<div style="display:flex;justify-content:flex-end;margin-bottom:2px;">${adminToggle}</div>` : ''));

  // Admin (non-clientPreview, non-group) tiles: clicking anywhere in the
  // tile body opens the Edit/View modal — same as clicking the Edit
  // button. Clicks on interactive controls (buttons, inputs, labels,
  // stage dots, the linked badge, ⋯ menu, checkboxes) are ignored via
  // onJobTileClick so they keep doing their own thing. clientPreview
  // tiles never get this — clients don't have openEdit, and their linked
  // badge already opens the side-compare panel via its own onclick.
  // clientTintStyle and tileAttr are mutually exclusive (tint fires only
  // under clientPreview; tileAttr only when !clientPreview).
  const tileAttr = (!clientPreview && !isGroupTile)
    ? ` onclick="onJobTileClick(event, ${j.id})" style="cursor:pointer;" title="Click to open Job Card"`
    : clientTintStyle;
  return `
  <div id="cv-tile-${j.id}" class="job-tile ${pc} ${pending?'is-pending':''} ${done?'is-done':''} ${!clientPreview && !isGroupTile && isPmChecked(j)?'pm-checked':''} ${blocked?'is-blocked':''} ${clientPreview?'is-client-preview':''} ${selectedNewJobIds.has(j.id)?'is-selected':''}"${tileAttr}>
    ${sideStats}
    ${clientTopRow}
    ${clientPreview ? '' : tileDeliveryRecordsHtml(j)}
    <div class="tile-head">
      ${selBox}
      ${clientPreview
        ? ''
        : `<span class="job-number-stack">
             <span class="job-id">#${j.id}</span>
             ${(j.stock_group_name || j.group_job_id) ? '<span class="mil-sign">MIL</span>' : ''}
             ${isGroupTile ? '' : productSeqHtml(j)}
           </span>${overDeliveredMarkHtml(j)}`}
      ${badge}
      ${clientPreview || isGroupTile ? '' : diCheckHtml(j) + pmCheckBoxHtml(j)}
      ${clientPreview ? '' : linkedJobBadgeHtml(j, false)}
      ${clientPreview ? '' : paperWaivedBadgeHtml(j)}
      ${priNorm === 'Urgent' ? '<span class="badge badge-urgent">URGENT</span>' : ''}
      ${j.is_shade_card ? '<span class="badge" style="background:#fce7f3;color:#9d174d;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;">Shade Card</span>' : ''}${deliveryPendingBadgeHtml(j)}
    </div>
    <div class="tile-name">${esc(j.name)}</div>
    ${clientPreview ? '' : `<div class="tile-sub">${j.client?esc(j.client):''}${j.client && j.jobcode?' · ':''}${j.jobcode?'<b>Code:</b> '+esc(j.jobcode):''}</div>`}
    ${clientBlockedBanner}
    ${machine}
    ${clientPipeline
      ? `<div class="pipeline" style="justify-content:center;">${clientPipeline}</div>`
      : `<div class="tile-ribbon" title="Click a step to move this job">${ribbon}</div>`}
    ${facts ? `<div class="tile-facts">${facts}</div>` : ''}
    ${clientPreview ? '' : overIssueBannerHtml(j)}
    ${clientPreview ? '' : isGroupTile ? ((opts && opts.groupChips) || '') : jobChipsHtml(j)}
    ${clientDeliveriesBreakdown(j, clientPreview)}
    ${clientPreview ? '' : `<div class="tile-actions">
      ${processWithoutPaperBtnHtml(j)}
      ${primary}
      ${updateBtn}
      ${more}
      ${(seeBtn('job_btn_record_delivery') && !done && canDeliverNow(j) && j.linked_job_id) ? `<button class="btn btn-sm ceo-hide finance-allow bf-delivery" style="font-weight:700;margin-left:auto;" onclick="openDeliverLinkedModal(${j.id})" title="Ship this job together with linked Job E-${j.linked_job_id} under one challan">Deliver Linked (with E-${j.linked_job_id})</button>` : ''}
      ${seeBtn('job_btn_record_delivery') && !clientPreview && !isGroupTile && j.is_shade_card && (!done || isShadePending(j)) ? `<span style="margin-left:auto;">${shadeDeliveryBtnHtml(j, `openEditWithDelivery(${j.id}, true)`)}</span>` : ''}
      ${(seeBtn('job_btn_record_delivery') && !done && canDeliverNow(j) && !isShadeOnly(j)) ? `<button class="btn btn-sm ceo-hide finance-allow bf-delivery" style="font-weight:700;${j.linked_job_id || j.is_shade_card ? '' : 'margin-left:auto;'}" onclick="openEditWithDelivery(${j.id})" title="Jump straight to the delivery ledger to record a shipment">Record Delivery</button>` : ''}
    </div>`}
  </div>`;
}

// Close a job's ⋯ menu after an action fires inside it.
function closeJobMore(elInsideMenu) {
  const d = elInsideMenu.closest('details.job-more');
  if (d) d.open = false;
}

// Build the inline SVG "machine" for a given stage index. When `pending`, a
// clock pre-state is shown instead. Animated classes (.sm) are paused by CSS
// until the tile is hovered. viewBox is a shared 120x70 canvas.
function stageMachineSVG(stageIndex, { pending, clientPreview, isNew, blocked, enhancedAnimations } = {}) {
  const open  = `<svg class="sm-svg" viewBox="0 0 120 70" xmlns="http://www.w3.org/2000/svg">`;
  const close = `</svg>`;
  const richAnimations = !!(clientPreview || enhancedAnimations);
  if (richAnimations && blocked) {
    return `<img class="sm-blocked-lottie" src="/blocked-rejected.gif" alt="Blocked job animation">`;
  }
  if (richAnimations && isNew) {
    return `<img class="sm-new-job-lottie" src="/new-job-cv.gif" alt="New job animation">`;
  }
  if (pending) {
    // Client View uses the requested Waiting animation by Rahul Chauhan
    // (LottieFiles, Lottie Simple License). Its chroma background is
    // removed in the local asset; internal Jobs tiles keep the clock SVG.
    if (richAnimations) {
      return `<img class="sm-pending-lottie" src="/pending-stock-waiting-transparent.gif" alt="Pending stock waiting animation">`;
    }
    return open + `
      <circle cx="60" cy="35" r="20" fill="#fff7ed" stroke="#fdba74" stroke-width="2"/>
      <line class="sm sm-clock" x1="60" y1="35" x2="60" y2="21" stroke="#9a3412" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="35" x2="69" y2="40" stroke="#9a3412" stroke-width="2" stroke-linecap="round"/>
      <circle cx="60" cy="35" r="2.5" fill="#9a3412"/>
    ` + close;
  }
  const paper = '#f5f4f0', edge = '#9e9c94', body = '#6b6960', ink = '#1a1a18';
  const blue = '#0C447C', blueLt = '#85B7EB', green = '#166534', amber = '#EF9F27';
  switch (stageIndex) {
    case 0: { // CTP platesetter ejecting a blue metallic plate vertically
      const ctpOpen = `<svg class="sm-svg sm-ctp-svg" viewBox="0 0 160 70" xmlns="http://www.w3.org/2000/svg">`;
      return ctpOpen + `
        <defs>
          <linearGradient id="ctpPlateMetal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#bde9ff"/>
            <stop offset="0.34" stop-color="#579fd0"/>
            <stop offset="0.66" stop-color="#8ac8ed"/>
            <stop offset="1" stop-color="#327caf"/>
          </linearGradient>
        </defs>

        <!-- Floor shadow and platesetter base -->
        <ellipse cx="82" cy="65" rx="61" ry="3" fill="#1b252b" opacity="0.18"/>
        <rect x="29" y="38" width="103" height="25" rx="4" fill="#e7e9e8" stroke="#68747a" stroke-width="0.8"/>
        <path d="M29 45 H132 V59 H29 Z" fill="#bcc5c9"/>
        <rect x="36" y="59" width="9" height="6" fill="#566168"/>
        <rect x="116" y="59" width="9" height="6" fill="#566168"/>

        <!-- Raised exposure housing and vertical output throat -->
        <path d="M45 37 L52 24 H108 L116 37 Z" fill="#f0f1ef" stroke="#68747a" stroke-width="0.8"/>
        <path d="M52 24 H108 L112 31 H48 Z" fill="#397fae" stroke="#255b7d" stroke-width="0.65"/>
        <rect x="59" y="31" width="42" height="8" rx="2" fill="#27343c"/>
        <rect x="63" y="32.5" width="34" height="3" rx="1.5" fill="#10171b"/>

        <!-- Output rollers rotate while the plate rises -->
        <g class="sm sm-spin">
          <circle cx="67" cy="36" r="3" fill="#7f8b91" stroke="#333e44" stroke-width="0.55"/>
          <path d="M67 33 V39 M64 36 H70" stroke="#dce3e6" stroke-width="0.65"/>
        </g>
        <g class="sm sm-spin-ccw">
          <circle cx="93" cy="36" r="3" fill="#7f8b91" stroke="#333e44" stroke-width="0.55"/>
          <path d="M93 33 V39 M90 36 H96" stroke="#dce3e6" stroke-width="0.65"/>
        </g>

        <!-- BLUE METALLIC PLATE rises vertically from inside the machine -->
        <g class="sm sm-ctp-plate-out">
          <rect x="61" y="4" width="38" height="42" rx="1" fill="url(#ctpPlateMetal)" stroke="#245f88" stroke-width="0.9"/>
          <rect x="64" y="7" width="32" height="36" fill="none" stroke="#d7f1ff" stroke-width="0.55"/>
          <!-- Burned plate artwork -->
          <rect x="67" y="10" width="14" height="2.2" rx="0.3" fill="#123e60"/>
          <rect x="67" y="14" width="10" height="0.9" fill="#174d73"/>
          <rect x="84" y="10" width="9" height="8" rx="0.5" fill="#174d73"/>
          <circle cx="87" cy="13" r="1" fill="#8ac8ed"/>
          <path d="M85 17 L88 14 L92 17 Z" fill="#8ac8ed"/>
          <g fill="#174d73" opacity="0.85">
            <rect x="67" y="21" width="25" height="0.8"/>
            <rect x="67" y="24" width="21" height="0.8"/>
            <rect x="67" y="27" width="24" height="0.8"/>
            <rect x="67" y="33" width="15" height="0.8"/>
            <rect x="67" y="36" width="20" height="0.8"/>
          </g>
          <!-- Traveling metallic reflection makes the plate read as aluminium -->
          <path class="sm sm-ctp-sheen" d="M62 4 H69 L84 46 H77 Z" fill="#fff" opacity="0.65"/>
        </g>

        <!-- Foreground throat hides the lower plate edge so it visibly emerges
             from inside the machine instead of floating over its front. -->
        <rect x="47" y="37" width="67" height="8" rx="1" fill="#e7e9e8" stroke="#68747a" stroke-width="0.45"/>
        <rect x="59" y="37" width="42" height="3.5" rx="1.5" fill="#182229"/>
        <circle class="sm sm-spin" cx="67" cy="39" r="2.2" fill="#7f8b91" stroke="#333e44" stroke-width="0.45"/>
        <circle class="sm sm-spin-ccw" cx="93" cy="39" r="2.2" fill="#7f8b91" stroke="#333e44" stroke-width="0.45"/>

        <!-- Laser/exposure glow visible through the front inspection window -->
        <rect x="49" y="44" width="50" height="10" rx="2" fill="#26343b"/>
        <rect class="sm sm-sweep" x="52" y="46" width="2.5" height="6" fill="#f4b942" opacity="0.95"/>
        <rect x="103" y="44" width="20" height="13" rx="2" fill="#39474e"/>
        <rect x="106" y="46" width="14" height="6" rx="1" fill="#79d3f4"/>
        <circle class="sm sm-ink-pulse" cx="107" cy="55" r="1.2" fill="#22a35a"/>
        <circle cx="112" cy="55" r="1.2" fill="#e6a323"/>
        <circle cx="117" cy="55" r="1.2" fill="#db4a42"/>

        <!-- Small side ventilation and CTP label -->
        <g stroke="#758087" stroke-width="0.55">
          <line x1="34" y1="48" x2="44" y2="48"/><line x1="34" y1="51" x2="44" y2="51"/>
          <line x1="34" y1="54" x2="44" y2="54"/>
        </g>
        <text x="75" y="60" text-anchor="middle" font-size="4" font-weight="700" fill="#3d4a51">CTP</text>
      ` + close;
    }
    case 1: // CMYK 4-tower sheet-fed offset press
      // Retains the original four-colour / moving-sheet story, but models
      // the user's reference more closely: feeder, enclosed cream towers
      // with sloped ink consoles, working cylinders, operator and delivery.
      const printOpen = `<svg class="sm-svg sm-printing-svg" viewBox="0 0 160 70" xmlns="http://www.w3.org/2000/svg">`;
      const cmyk = [
        { x: 43, ink: '#1a1a18', edge: '#000' },     // K
        { x: 67, ink: '#f7c423', edge: '#9c7a05' },  // Y
        { x: 91, ink: '#d62593', edge: '#8c1761' },  // M
        { x: 115, ink: '#00a2e2', edge: '#006a93' }, // C
      ];
      const tower = ({ x, ink: tInk, edge: tEdge }) => `
        <!-- Cream safety enclosure and sloped ink-console head -->
        <path d="M${x-9} 19 L${x-7} 7 L${x+5} 5 L${x+9} 13 L${x+9} 53 L${x-9} 53 Z"
              fill="#eee5df" stroke="#8b817b" stroke-width="0.55"/>
        <path d="M${x-6} 8 L${x+4} 7 L${x+7} 13 L${x-5} 15 Z" fill="#443d3a"/>
        <!-- Ink fountain strip identifies the CMYK unit -->
        <path d="M${x-5.2} 14 L${x+6.2} 12 L${x+6.8} 14.5 L${x-4.8} 16.5 Z"
              fill="${tInk}" stroke="${tEdge}" stroke-width="0.3"/>
        <!-- Access handle and status lights, matching the reference towers -->
        <rect x="${x-6.6}" y="20" width="1.5" height="9" rx="0.7" fill="#332d2b"/>
        <circle cx="${x-5.8}" cy="35" r="0.75" fill="#2f2a28"/>
        <circle cx="${x-5.8}" cy="38" r="0.65" fill="#1f8a4c"/>
        <!-- Open lower window reveals the plate, blanket and impression cylinders -->
        <rect x="${x-2.8}" y="25" width="10.4" height="23" rx="1" fill="#d4d0cb" stroke="#8b817b" stroke-width="0.35"/>
        <g class="sm sm-spin">
          <circle cx="${x+2.4}" cy="29.5" r="3.3" fill="#aaa9a3" stroke="#4b4a46" stroke-width="0.55"/>
          <line x1="${x+2.4}" y1="26.7" x2="${x+2.4}" y2="32.3" stroke="${tInk}" stroke-width="0.75"/>
        </g>
        <g class="sm sm-spin-ccw">
          <circle cx="${x+2.4}" cy="37" r="4.1" fill="#6f91b4" stroke="#294d72" stroke-width="0.65"/>
          <line x1="${x-0.9}" y1="37" x2="${x+5.7}" y2="37" stroke="#dceafa" stroke-width="0.7"/>
        </g>
        <g class="sm sm-spin">
          <circle cx="${x+2.4}" cy="46" r="4.1" fill="#696a68" stroke="#343532" stroke-width="0.65"/>
          <circle cx="${x+2.4}" cy="46" r="1" fill="#d9d6d0"/>
        </g>
      `;
      return printOpen + `
        <!-- Long steel press bed and machine feet -->
        <rect x="18" y="52" width="119" height="9" rx="1" fill="#a59b95" stroke="#655d59" stroke-width="0.55"/>
        <path d="M25 61 V68 M49 61 V68 M73 61 V68 M97 61 V68 M124 61 V68" stroke="#4d4743" stroke-width="1.2"/>

        <!-- LEFT delivery: printed sheets leave the press and settle into a stack -->
        <path d="M17 43 H27 L24 51 H12 Z" fill="#78aee5" stroke="#366b9e" stroke-width="0.55"/>
        <rect x="1" y="48" width="17" height="13" fill="#f5f4f0" stroke="#8b817b" stroke-width="0.45"/>
        <g stroke="#a8a39d" stroke-width="0.45">
          <line x1="2" y1="51" x2="17" y2="51"/><line x1="2" y1="54" x2="17" y2="54"/>
          <line x1="2" y1="57" x2="17" y2="57"/><line x1="2" y1="60" x2="17" y2="60"/>
        </g>
        <rect x="3" y="49" width="3" height="1.2" fill="#1a1a18"/>
        <rect x="6.6" y="49" width="3" height="1.2" fill="#f7c423"/>
        <rect x="10.2" y="49" width="3" height="1.2" fill="#d62593"/>
        <rect x="13.8" y="49" width="3" height="1.2" fill="#00a2e2"/>

        ${cmyk.map(tower).join('')}

        <!-- Paper enters from the right and travels through every cylinder nip -->
        <line x1="18" y1="50.5" x2="133" y2="50.5" stroke="#77736e" stroke-width="0.7" stroke-dasharray="2 1"/>
        <g class="sm sm-print-sheet-left">
          <!-- Starts completely plain; each colour appears only after its tower -->
          <rect x="121" y="45" width="20" height="7" rx="0.6" fill="${paper}" stroke="${edge}" stroke-width="0.6"/>
          <rect class="sm sm-print-c" x="123" y="46.2" width="6" height="1.1" fill="${cmyk[3].ink}"/>
          <rect class="sm sm-print-m" x="130" y="46.2" width="5.5" height="1.1" fill="${cmyk[2].ink}"/>
          <rect class="sm sm-print-y" x="123" y="48.1" width="12.5" height="1" fill="${cmyk[1].ink}"/>
          <rect class="sm sm-print-k" x="123" y="50" width="9" height="0.8" fill="${cmyk[0].ink}"/>
        </g>

        <!-- Angled operator console on the RIGHT -->
        <path d="M131 35 L145 32 L149 39 L136 43 Z" fill="#ded7d1" stroke="#7d746f" stroke-width="0.6"/>
        <path d="M134 35.5 L143.5 33.7 L146 38 L136.5 40 Z" fill="#203f61" stroke="#142b42" stroke-width="0.4"/>
        <g fill="#62d2ff">
          <rect x="136" y="35.8" width="3.2" height="0.8" transform="rotate(-10 136 35.8)"/>
          <rect x="140" y="35" width="2.6" height="0.8" transform="rotate(-10 140 35)"/>
        </g>
        <path d="M137 43 V58 H147 V40" fill="#c9c1bb" stroke="#7d746f" stroke-width="0.55"/>

        <!-- Operator on the right actively using the screen -->
        <g stroke="#263d70" stroke-width="0.45">
          <circle cx="153" cy="23" r="2.4" fill="#b96d45" stroke="#70402a"/>
          <path d="M150 26 L156 26 L157.5 40 L155.4 44 L155 61 L152.5 61 L151.5 44 L148.8 39 Z" fill="#273b68"/>
          <path d="M150.5 27 L147 35 L142 37" fill="none" stroke="#b96d45" stroke-width="1.4" stroke-linecap="round"/>
          <path d="M155.5 27 L151 35 L145 37" fill="none" stroke="#b96d45" stroke-width="1.4" stroke-linecap="round"/>
          <path d="M150 26 L153 33 L156 26" fill="#f2b51d"/>
          <path d="M151 21 Q154 18 156 21" fill="#202a3b" stroke="#202a3b" stroke-width="1.2"/>
        </g>
      ` + close;
    case 2: { // Roller coater with UV curing and glossy sheet delivery
      const coatingOpen = `<svg class="sm-svg sm-coating-svg" viewBox="0 0 160 70" xmlns="http://www.w3.org/2000/svg">`;
      return coatingOpen + `
        <!-- Heavy machine base and floor shadow -->
        <ellipse cx="82" cy="65" rx="70" ry="3" fill="#1e2529" opacity="0.16"/>
        <rect x="32" y="53" width="103" height="10" rx="2" fill="#68747a" stroke="#354047" stroke-width="0.7"/>
        <rect x="40" y="61" width="8" height="5" fill="#3d484e"/>
        <rect x="120" y="61" width="8" height="5" fill="#3d484e"/>

        <!-- LEFT feeder: a stack of visibly matte, plain sheets -->
        <path d="M2 39 H28 L34 46 H8 Z" fill="#89b8df" stroke="#3c7098" stroke-width="0.65"/>
        <rect x="4" y="48" width="25" height="13" fill="#dedbd5" stroke="#89857f" stroke-width="0.5"/>
        <g stroke="#aaa7a0" stroke-width="0.45">
          <line x1="6" y1="51" x2="27" y2="51"/><line x1="6" y1="54" x2="27" y2="54"/>
          <line x1="6" y1="57" x2="27" y2="57"/><line x1="6" y1="60" x2="27" y2="60"/>
        </g>

        <!-- Enclosed coating unit -->
        <path d="M34 17 L43 9 H101 L111 18 V55 H34 Z" fill="#eae7e1" stroke="#74716c" stroke-width="0.8"/>
        <path d="M43 9 H101 L106 15 H38 Z" fill="#3479aa" stroke="#205676" stroke-width="0.65"/>
        <rect x="42" y="20" width="59" height="30" rx="2" fill="#354047" stroke="#182126" stroke-width="0.7"/>

        <!-- Clear coating reservoir and metering/anilox roller -->
        <path d="M50 15 H84 L80 22 H54 Z" fill="#f4b942" stroke="#9c6414" stroke-width="0.65"/>
        <path d="M53 17 H81 L79 20 H55 Z" fill="#ffd978" opacity="0.9"/>
        <g class="sm sm-spin-ccw">
          <circle cx="67" cy="27" r="6" fill="#cf9a35" stroke="#744f17" stroke-width="0.75"/>
          <path d="M67 21 V33 M61 27 H73" stroke="#ffe3a0" stroke-width="0.8"/>
        </g>

        <!-- Coating cylinder above; impression cylinder presses sheet below -->
        <g class="sm sm-spin">
          <circle cx="67" cy="39" r="8" fill="#527fa2" stroke="#244c69" stroke-width="0.85"/>
          <path d="M67 31 V47 M59 39 H75" stroke="#d9ecf8" stroke-width="1"/>
          <path d="M61 34 A8 8 0 0 1 73 34" fill="none" stroke="#f4b942" stroke-width="2"/>
        </g>
        <g class="sm sm-spin-ccw">
          <circle cx="67" cy="51" r="7" fill="#767b7e" stroke="#343a3d" stroke-width="0.8"/>
          <circle cx="67" cy="51" r="1.5" fill="#d7dcde"/>
          <path d="M60 51 H74" stroke="#c5cbcd" stroke-width="0.8"/>
        </g>

        <!-- Animated coating droplets feed the metering roller -->
        <circle class="sm sm-drop" cx="62" cy="20" r="1.2" fill="#f4b942"/>
        <circle class="sm sm-drop d2" cx="67" cy="19" r="1.2" fill="#ffd36b"/>
        <circle class="sm sm-drop d3" cx="72" cy="20" r="1.2" fill="#f4b942"/>

        <!-- UV / hot-air curing tunnel after coating -->
        <path d="M103 24 H133 L140 31 V55 H103 Z" fill="#e5e1dc" stroke="#74716c" stroke-width="0.75"/>
        <rect x="108" y="29" width="25" height="18" rx="1.5" fill="#29353b"/>
        <g class="sm sm-uv-glow" opacity="0.55" fill="#ffd34f">
          <rect x="111" y="31" width="3" height="14" rx="1"/>
          <rect x="118" y="31" width="3" height="14" rx="1"/>
          <rect x="125" y="31" width="3" height="14" rx="1"/>
        </g>
        <rect x="132" y="18" width="5" height="9" rx="1" fill="#45535a"/>
        <circle cx="134.5" cy="20.5" r="0.8" fill="#24a45a"/>
        <circle cx="134.5" cy="23.5" r="0.8" fill="#e84e46"/>

        <!-- Plain MATTE sheet moves into the coating rollers -->
        <g class="sm sm-coat-sheet-in">
          <rect x="12" y="43" width="26" height="10" rx="0.7" fill="#e3e1dc" stroke="#8f8b84" stroke-width="0.65"/>
          <rect x="15" y="45.5" width="11" height="1" fill="#aaa7a0"/>
          <rect x="15" y="48" width="17" height="0.8" fill="#b9b6b0"/>
          <rect x="15" y="50.2" width="13" height="0.7" fill="#c2bfb9"/>
        </g>

        <!-- Glossy coated sheet exits the dryer on the RIGHT -->
        <g class="sm sm-coat-sheet-out">
          <rect x="121" y="42" width="29" height="11" rx="0.8" fill="#f6f5ef" stroke="#a36b13" stroke-width="0.7"/>
          <rect x="124" y="44" width="10" height="1.2" fill="#0C447C"/>
          <rect x="124" y="46.5" width="18" height="1" fill="#d62593"/>
          <rect x="124" y="49" width="14" height="0.8" fill="#f7c423"/>
          <path class="sm sm-coat-shine" d="M126 42 L132 42 L127 53 L121 53 Z" fill="#fff" opacity="0.92"/>
          <path class="sm sm-sparkle" d="M144 38 L145.3 41 L148 42 L145.3 43 L144 46 L142.7 43 L140 42 L142.7 41 Z" fill="#ffd34f"/>
          <path class="sm sm-sparkle s2" d="M153 43 L154 45 L156 46 L154 47 L153 49 L152 47 L150 46 L152 45 Z" fill="#fff2a8"/>
          <path class="sm sm-sparkle s3" d="M138 50 L139 52 L141 53 L139 54 L138 56 L137 54 L135 53 L137 52 Z" fill="#ffd34f"/>
          <circle class="sm sm-sparkle" cx="150" cy="37" r="1.4" fill="#fff" style="animation-delay:1.1s"/>
        </g>

        <!-- Continuous sheet path through coater and curing tunnel -->
        <line x1="28" y1="49" x2="154" y2="49" stroke="#8b8882" stroke-width="0.65" stroke-dasharray="2 1"/>
      ` + close;
    }
    case 3: { // Automatic flatbed platen die-cutting machine
      const dieOpen = `<svg class="sm-svg sm-diecut-svg" viewBox="0 0 160 70" xmlns="http://www.w3.org/2000/svg">`;
      return dieOpen + `
        <!-- Floor shadow and heavy industrial base -->
        <ellipse cx="82" cy="65" rx="68" ry="3" fill="#20201d" opacity="0.18"/>
        <rect x="35" y="53" width="87" height="10" rx="2" fill="#626a70" stroke="#30363a" stroke-width="0.7"/>
        <rect x="41" y="61" width="8" height="5" fill="#3e4448"/>
        <rect x="108" y="61" width="8" height="5" fill="#3e4448"/>

        <!-- Left sheet feeder with a visible pile and suction pickup -->
        <path d="M2 39 H30 L36 46 H8 Z" fill="#7eb4e6" stroke="#356891" stroke-width="0.65"/>
        <rect x="4" y="48" width="27" height="13" fill="#d9d6d0" stroke="#85817b" stroke-width="0.5"/>
        <g stroke="#a5a19b" stroke-width="0.45">
          <line x1="6" y1="51" x2="29" y2="51"/><line x1="6" y1="54" x2="29" y2="54"/>
          <line x1="6" y1="57" x2="29" y2="57"/><line x1="6" y1="60" x2="29" y2="60"/>
        </g>
        <path d="M11 38 H25 M18 38 V43" stroke="#285a83" stroke-width="1"/>

        <!-- Enclosed cream-and-blue automatic platen die cutter -->
        <path d="M36 17 L45 8 H108 L121 18 V55 H36 Z" fill="#ece7e1" stroke="#77736e" stroke-width="0.8"/>
        <path d="M45 8 H108 L115 15 H40 Z" fill="#3777a9" stroke="#245475" stroke-width="0.6"/>
        <rect x="45" y="19" width="62" height="32" rx="2" fill="#303a40" stroke="#151b1f" stroke-width="0.7"/>
        <rect x="49" y="23" width="54" height="24" rx="1" fill="#c9d1d4" stroke="#697277" stroke-width="0.5"/>

        <!-- Upper platen carries a steel carton-profile cutting die -->
        <g class="sm sm-die-head">
          <rect x="52" y="24" width="48" height="9" rx="1" fill="#d28a42" stroke="#74491f" stroke-width="0.6"/>
          <path d="M61 27 H69 V25 H78 V27 H87 V30 H78 V32 H69 V30 H61 Z"
                fill="none" stroke="#f2f2ed" stroke-width="1.1" stroke-linejoin="round"/>
          <path d="M69 25 V32 M78 25 V32" stroke="#f2f2ed" stroke-width="0.55" stroke-dasharray="1.3 0.8"/>
        </g>

        <!-- Lower impression platen; sheet is cut between the two -->
        <rect x="50" y="42" width="52" height="6" rx="1" fill="#7d8588" stroke="#3d4447" stroke-width="0.6"/>
        <rect x="53" y="42" width="46" height="1.2" fill="#d8dcdd"/>

        <!-- Large moving flywheel makes the machine visibly mechanical -->
        <g class="sm sm-spin">
          <circle cx="113" cy="34" r="8" fill="#4d7190" stroke="#20394e" stroke-width="0.8"/>
          <circle cx="113" cy="34" r="2" fill="#d9e3ea"/>
          <path d="M113 27 V41 M106 34 H120" stroke="#d9e3ea" stroke-width="1.1"/>
        </g>

        <!-- Control screen and safety buttons -->
        <rect x="38" y="20" width="8" height="15" rx="1" fill="#39434a"/>
        <rect x="39.5" y="22" width="5" height="5" fill="#6ed4f5"/>
        <circle cx="40.5" cy="30" r="0.8" fill="#22a35a"/>
        <circle cx="43.5" cy="30" r="0.8" fill="#e34b42"/>

        <!-- Flat printed sheet travels from feeder into the cutting chamber -->
        <g class="sm sm-die-sheet-in">
          <rect x="18" y="43" width="18" height="7" rx="0.6" fill="#f6f4ed" stroke="#8d8982" stroke-width="0.55"/>
          <rect x="21" y="45" width="7" height="1" fill="#0C447C"/>
          <rect x="21" y="47" width="11" height="0.7" fill="#d62593" opacity="0.8"/>
        </g>

        <!-- Die-cut CARTON BLANK exits: panels, glue flap and folding scores -->
        <g class="sm sm-die-blank-out">
          <path d="M102 39 H108 V36 H116 V39 H124 V36 H132 V39 H138 V48 H132 V51 H124 V48 H116 V51 H108 V48 H102 Z"
                fill="#f0c064" stroke="#8a5520" stroke-width="0.75" stroke-linejoin="round"/>
          <path d="M108 39 V48 M116 39 V48 M124 39 V48 M132 39 V48"
                stroke="#8a5520" stroke-width="0.55" stroke-dasharray="1.5 1"/>
          <rect x="118" y="41" width="4" height="1.2" fill="#0C447C"/>
          <rect x="118" y="43" width="8" height="0.8" fill="#d62593"/>
        </g>

        <!-- Right-side receiving belt -->
        <path d="M121 49 H157 L153 56 H121 Z" fill="#88a9bd" stroke="#405f72" stroke-width="0.6"/>
        <circle class="sm sm-spin" cx="130" cy="54" r="2.3" fill="#394b56"/>
        <circle class="sm sm-spin" cx="147" cy="54" r="2.3" fill="#394b56"/>
      ` + close;
    }
    case 4: // Breaking — worker strikes a pallet of die-cut sheets; waste flies off
      if (richAnimations) {
        return `<img class="sm-sorting-lottie" src="/sorting-medicine-magnified-v3.webp" alt="Medicine carton magnifying animation">`;
      }
      // ── Visual story ─────────────────────────────────────────
      // PALLET base at the bottom (wood slats). Above it, a STACK of
      // die-cut cardboard sheets, layered as many thin strips of
      // alternating warm tan tones. Three LOT labels with miniature
      // barcodes sit on the front face so the stack reads as
      // finished, labelled work — not raw paper. A HAMMER hangs
      // above the stack and strikes down on a 1.7s alternate cycle.
      // Three CARDBOARD WASTE BITS on the right edge of the stack
      // drift outward and fade as the hammer strikes, conveying the
      // 'breaking off the offcuts' moment. A WORKER silhouette in a
      // hi-vis vest stands on the right, the way the user's reference
      // shows an operator breaking cartons by hand.
      // ───────────────────────────────────────────────────────────
      return open + `
        <!-- Soft floor shadow under the pallet -->
        <ellipse cx="46" cy="63" rx="44" ry="2" fill="#1a1a18" opacity="0.22"/>

        <!-- STACK of die-cut cardboard sheets on the pallet -->
        <g>
          <rect x="8" y="22" width="78" height="3" fill="#c8946a" stroke="#7a4a1c" stroke-width="0.3"/>
          <rect x="8" y="25" width="78" height="3" fill="#d9a87c" stroke="#7a4a1c" stroke-width="0.3"/>
          <rect x="8" y="28" width="78" height="3" fill="#c8946a" stroke="#7a4a1c" stroke-width="0.3"/>
          <rect x="8" y="31" width="78" height="3" fill="#d9a87c" stroke="#7a4a1c" stroke-width="0.3"/>
          <rect x="8" y="34" width="78" height="3" fill="#c8946a" stroke="#7a4a1c" stroke-width="0.3"/>
          <rect x="8" y="37" width="78" height="3" fill="#d9a87c" stroke="#7a4a1c" stroke-width="0.3"/>
          <rect x="8" y="40" width="78" height="3" fill="#c8946a" stroke="#7a4a1c" stroke-width="0.3"/>
          <rect x="8" y="43" width="78" height="3" fill="#d9a87c" stroke="#7a4a1c" stroke-width="0.3"/>
          <rect x="8" y="46" width="78" height="3" fill="#c8946a" stroke="#7a4a1c" stroke-width="0.3"/>
          <rect x="8" y="49" width="78" height="3" fill="#d9a87c" stroke="#7a4a1c" stroke-width="0.3"/>

          <!-- Three LOT labels on the stack face, each with a small barcode -->
          <g>
            <rect x="14" y="38" width="14" height="9" fill="#f5f0e6" stroke="#5a3e1c" stroke-width="0.3"/>
            <rect x="16" y="40"   width="10" height="0.7" fill="#3a2a1a"/>
            <rect x="16" y="41.6" width="8"  height="0.5" fill="#3a2a1a" opacity="0.7"/>
            <g fill="#3a2a1a">
              <rect x="16"   y="43.5" width="0.4" height="2"/><rect x="16.7" y="43.5" width="0.8" height="2"/>
              <rect x="17.9" y="43.5" width="0.4" height="2"/><rect x="18.7" y="43.5" width="1"   height="2"/>
              <rect x="20.1" y="43.5" width="0.4" height="2"/><rect x="20.9" y="43.5" width="0.7" height="2"/>
              <rect x="22"   y="43.5" width="0.4" height="2"/><rect x="22.8" y="43.5" width="1.1" height="2"/>
              <rect x="24.3" y="43.5" width="0.4" height="2"/><rect x="25.1" y="43.5" width="0.8" height="2"/>
            </g>
          </g>
          <g>
            <rect x="36" y="38" width="14" height="9" fill="#f5f0e6" stroke="#5a3e1c" stroke-width="0.3"/>
            <rect x="38" y="40"   width="10" height="0.7" fill="#3a2a1a"/>
            <rect x="38" y="41.6" width="8"  height="0.5" fill="#3a2a1a" opacity="0.7"/>
            <g fill="#3a2a1a">
              <rect x="38"   y="43.5" width="0.4" height="2"/><rect x="38.7" y="43.5" width="0.8" height="2"/>
              <rect x="39.9" y="43.5" width="0.4" height="2"/><rect x="40.7" y="43.5" width="1"   height="2"/>
              <rect x="42.1" y="43.5" width="0.4" height="2"/><rect x="42.9" y="43.5" width="0.7" height="2"/>
              <rect x="44"   y="43.5" width="0.4" height="2"/><rect x="44.8" y="43.5" width="1.1" height="2"/>
              <rect x="46.3" y="43.5" width="0.4" height="2"/><rect x="47.1" y="43.5" width="0.8" height="2"/>
            </g>
          </g>
          <g>
            <rect x="58" y="38" width="14" height="9" fill="#f5f0e6" stroke="#5a3e1c" stroke-width="0.3"/>
            <rect x="60" y="40"   width="10" height="0.7" fill="#3a2a1a"/>
            <rect x="60" y="41.6" width="8"  height="0.5" fill="#3a2a1a" opacity="0.7"/>
            <g fill="#3a2a1a">
              <rect x="60"   y="43.5" width="0.4" height="2"/><rect x="60.7" y="43.5" width="0.8" height="2"/>
              <rect x="61.9" y="43.5" width="0.4" height="2"/><rect x="62.7" y="43.5" width="1"   height="2"/>
              <rect x="64.1" y="43.5" width="0.4" height="2"/><rect x="64.9" y="43.5" width="0.7" height="2"/>
              <rect x="66"   y="43.5" width="0.4" height="2"/><rect x="66.8" y="43.5" width="1.1" height="2"/>
              <rect x="68.3" y="43.5" width="0.4" height="2"/><rect x="69.1" y="43.5" width="0.8" height="2"/>
            </g>
          </g>
        </g>

        <!-- CARDBOARD WASTE BITS — drift off the right edge as the hammer strikes -->
        <g fill="#d9a87c" stroke="#7a4a1c" stroke-width="0.3">
          <polygon class="sm sm-waste1" points="88,26 92,24 93.5,28 89,29"/>
          <polygon class="sm sm-waste2" points="92,36 96,34 97,38 92.5,39"/>
          <polygon class="sm sm-waste3" points="88,46 92,44 93,48 89,49"/>
        </g>

        <!-- PALLET base (wood slats) -->
        <g>
          <rect x="4" y="54" width="86" height="8" fill="#8b6c3e" stroke="#5a3e1c" stroke-width="0.4"/>
          <g stroke="#5a3e1c" stroke-width="0.4">
            <line x1="14" y1="54" x2="14" y2="62"/>
            <line x1="28" y1="54" x2="28" y2="62"/>
            <line x1="46" y1="54" x2="46" y2="62"/>
            <line x1="62" y1="54" x2="62" y2="62"/>
            <line x1="78" y1="54" x2="78" y2="62"/>
          </g>
        </g>

        <!-- WORKER silhouette in hi-vis vest on the right -->
        <g>
          <!-- Body (dark) -->
          <rect x="102" y="38" width="14" height="22" fill="#2a2a26"/>
          <!-- Yellow safety vest -->
          <rect x="100" y="36" width="18" height="18" fill="#f7e423" stroke="#9c8005" stroke-width="0.3"/>
          <!-- Reflective stripes -->
          <rect x="100" y="44" width="18" height="0.7" fill="#fff" opacity="0.7"/>
          <rect x="100" y="46" width="18" height="0.7" fill="#fff" opacity="0.7"/>
          <!-- Head + hair + glasses -->
          <circle cx="108" cy="29" r="3.6" fill="#d4a574"/>
          <path d="M104.5 29 Q104.5 24 108 24 Q111.5 24 111.5 29 Z" fill="#2a1a0a"/>
          <rect x="105.5" y="28.5" width="5" height="1" fill="#0a0a08"/>

          <!-- ARM + HAMMER — swings around the shoulder pivot (100, 38)
               from raised-back (+30°) to struck-forward (-55°). When
               the rotation lands at -55°, the hammer head ends up just
               above the right edge of the stack, in sync with the
               waste pieces flying off (both 1.7s alternate). -->
          <g class="sm sm-swing" style="transform-origin: 100px 38px">
            <!-- Forearm (skin colour) extending up from the shoulder -->
            <rect x="98" y="20" width="4" height="18" rx="0.6" fill="#d4a574" stroke="#7a5c3e" stroke-width="0.3"/>
            <!-- Wrist / hand grip -->
            <circle cx="100" cy="19" r="2.3" fill="#d4a574" stroke="#7a5c3e" stroke-width="0.3"/>
            <!-- Wooden hammer handle -->
            <rect x="98.5" y="6" width="3" height="13" fill="#7a5c3e" stroke="#3a2a1a" stroke-width="0.3"/>
            <!-- Steel hammer head -->
            <rect x="92" y="0" width="14" height="6" rx="0.6" fill="#5a5a55" stroke="#1a1a18" stroke-width="0.5"/>
            <!-- Polished highlight on the head -->
            <rect x="93" y="1" width="12" height="1.2" fill="#fff" opacity="0.5"/>
          </g>
        </g>
      ` + close;
    case 5: { // Automatic folder-gluer: flat blank in, glued carton out
      const pastingOpen = `<svg class="sm-svg sm-pasting-svg" viewBox="0 0 160 70" xmlns="http://www.w3.org/2000/svg">`;
      return pastingOpen + `
        <!-- Long folder-gluer chassis and moving conveyor -->
        <ellipse cx="82" cy="65" rx="72" ry="3" fill="#20282d" opacity="0.16"/>
        <rect x="15" y="49" width="132" height="11" rx="2" fill="#65737b" stroke="#344149" stroke-width="0.7"/>
        <line class="sm sm-paste-belt" x1="18" y1="52" x2="144" y2="52" stroke="#d8e1e5" stroke-width="2" stroke-dasharray="5 3"/>
        <rect x="24" y="59" width="7" height="7" fill="#3d484e"/>
        <rect x="130" y="59" width="7" height="7" fill="#3d484e"/>
        <g fill="#3a464d" stroke="#1e282d" stroke-width="0.5">
          <circle class="sm sm-spin" cx="28" cy="54" r="3"/><circle class="sm sm-spin-ccw" cx="52" cy="54" r="3"/>
          <circle class="sm sm-spin" cx="108" cy="54" r="3"/><circle class="sm sm-spin-ccw" cx="134" cy="54" r="3"/>
        </g>

        <!-- Enclosed folding section with pressure belts -->
        <path d="M45 18 L53 10 H113 L124 20 V50 H45 Z" fill="#ece8e2" stroke="#77736e" stroke-width="0.8"/>
        <path d="M53 10 H113 L119 16 H49 Z" fill="#397dad" stroke="#245a7c" stroke-width="0.65"/>
        <rect x="52" y="23" width="63" height="22" rx="2" fill="#303b41"/>
        <path d="M55 27 L78 42 M112 27 L89 42" stroke="#82a8bd" stroke-width="3.5" stroke-linecap="round"/>
        <path d="M55 29 L78 44 M112 29 L89 44" stroke="#dce6eb" stroke-width="0.8" stroke-dasharray="3 2"/>

        <!-- Glue reservoir, hose and nozzle over the glue flap -->
        <rect x="63" y="5" width="22" height="10" rx="2" fill="#f0b842" stroke="#8d5b14" stroke-width="0.65"/>
        <path d="M74 15 C74 21 68 21 68 30" fill="none" stroke="#9a671d" stroke-width="1.6"/>
        <path d="M65 29 H71 L69 34 H67 Z" fill="#a66b17"/>
        <circle class="sm sm-glue" cx="68" cy="36" r="1.8" fill="#f0b842"/>

        <!-- Control screen and status lights -->
        <rect x="117" y="25" width="10" height="16" rx="1.5" fill="#3c474d"/>
        <rect x="119" y="27" width="6" height="6" fill="#72d1f1"/>
        <circle cx="120" cy="37" r="0.9" fill="#22a35a"/>
        <circle cx="124" cy="37" r="0.9" fill="#e34b42"/>

        <!-- FLAT DIE-CUT CARTON BLANK enters from the left -->
        <g class="sm sm-paste-blank-in">
          <path d="M3 38 H10 V34 H19 V38 H28 V34 H37 V38 H44 V48 H37 V52 H28 V48 H19 V52 H10 V48 H3 Z"
                fill="#cfe2f6" stroke="#0C447C" stroke-width="0.7" stroke-linejoin="round"/>
          <path d="M10 38 V48 M19 38 V48 M28 38 V48 M37 38 V48" stroke="#0C447C" stroke-width="0.45" stroke-dasharray="1.5 1"/>
          <rect x="21" y="40" width="9" height="1.1" fill="#0C447C"/>
          <rect x="21" y="42.5" width="13" height="0.8" fill="#d62593"/>
        </g>

        <!-- Inside the machine, side panels fold inward over the glue seam -->
        <g class="sm sm-paste-fold-stage">
          <rect x="73" y="37" width="15" height="10" fill="#cfe2f6" stroke="#0C447C" stroke-width="0.6"/>
          <rect class="sm sm-paste-flap-l" x="61" y="37" width="12" height="10" fill="#e6f0fa" stroke="#0C447C" stroke-width="0.6"/>
          <rect class="sm sm-paste-flap-r" x="88" y="37" width="12" height="10" fill="#e6f0fa" stroke="#0C447C" stroke-width="0.6"/>
          <rect x="74.5" y="39" width="8" height="1" fill="#0C447C"/>
          <path d="M87 36 C88 38 88 43 87 46" stroke="#f0b842" stroke-width="1.4" fill="none"/>
        </g>

        <!-- FINISHED GLUED MEDICINE CARTON exits on the right -->
        <g class="sm sm-paste-box-out">
          <path d="M116 34 L137 34 L137 50 L116 50 Z" fill="#cfe2f6" stroke="#0C447C" stroke-width="0.7"/>
          <path d="M116 34 L121 29 L142 29 L137 34 Z" fill="#edf5fb" stroke="#0C447C" stroke-width="0.7"/>
          <path d="M137 34 L142 29 L142 45 L137 50 Z" fill="#85B7EB" stroke="#0C447C" stroke-width="0.7"/>
          <path d="M118 38 Q126 35 135 38 L135 41 Q126 39 118 41 Z" fill="#0C447C" opacity="0.8"/>
          <rect x="119" y="43" width="13" height="1" fill="#0C447C"/>
          <rect x="119" y="45.5" width="9" height="0.7" fill="#d62593"/>
          <!-- Amber seam confirms that the carton has been glued -->
          <line x1="137" y1="35" x2="137" y2="49" stroke="#f0b842" stroke-width="1.1"/>
        </g>
      ` + close;
    }
    case 6: // Finished — sheets stack from the bottom up with overshoot bounce
      // Client View loops only the opening operator-loading scene from
      // prakash sharma's free Logistics animation (Lottie Simple License).
      if (richAnimations) {
        return `<img class="sm-ready-lottie" src="/ready-operators-loading-styled-v3.webp" alt="Ready to deliver loading animation">`;
      }
      return open + `
        <!-- Floor shadow -->
        <ellipse cx="60" cy="60" rx="36" ry="2" fill="${edge}" opacity="0.25"/>
        <rect x="30" y="50" width="60" height="8" rx="1" fill="${paper}" stroke="${edge}"/>
        <rect class="sm sm-stack1" x="30" y="41" width="60" height="8" rx="1" fill="${paper}" stroke="${edge}"/>
        <rect class="sm sm-stack2" x="30" y="32" width="60" height="8" rx="1" fill="${paper}" stroke="${edge}"/>
        <rect class="sm sm-stack3" x="30" y="23" width="60" height="8" rx="1" fill="${paper}" stroke="${edge}"/>
        <!-- Top sheet highlight stripe so the stack reads as multiple layers -->
        <line x1="32" y1="24.5" x2="88" y2="24.5" stroke="#fff" stroke-width="0.6"/>
      ` + close;
    case 7: // Delivered — truck rolls; exhaust puffs; road dashes pass underneath
      // Client View uses Matthew Vargas's free Warehouse Delivery animation
      // (Lottie Simple License), restyled with yellow trucks and a red/cream
      // warehouse and stored locally for reliable playback.
      if (richAnimations) {
        return `<img class="sm-delivery-lottie" src="/delivered-warehouse-precise-v3.webp" alt="Delivered warehouse and trucks animation">`;
      }
      return open + `
        <!-- Road with moving dashes -->
        <line x1="10" y1="56" x2="110" y2="56" stroke="${edge}" stroke-width="2"/>
        <line class="sm sm-road" x1="10" y1="60" x2="110" y2="60" stroke="${edge}" stroke-width="1.2" stroke-dasharray="6 12"/>
        <!-- Exhaust puffs trailing behind the truck -->
        <g fill="${edge}" opacity="0.7">
          <circle class="sm sm-exhaust"    cx="22" cy="36" r="2.5"/>
          <circle class="sm sm-exhaust e2" cx="22" cy="36" r="2.5"/>
          <circle class="sm sm-exhaust e3" cx="22" cy="36" r="2.5"/>
        </g>
        <g class="sm sm-drive">
          <!-- Truck body sits DIRECTLY on the road line (y=56). Wheels
               are drawn as arcs half-embedded in the body so they read
               as attached and never look detached mid-animation. -->
          <rect x="22" y="34" width="42" height="22" rx="2" fill="${blue}"/>
          <path d="M64 40 h14 l8 8 v8 h-22 z" fill="${blueLt}" stroke="${blue}"/>
          <rect x="68" y="42" width="10" height="7" rx="1" fill="#eaf2fb"/>
          <!-- Headlight -->
          <circle cx="86" cy="52" r="1.2" fill="${amber}"/>
          <!-- Wheels drawn as bottom-half arcs anchored to the truck's
               lower edge, no rotation animation. Always visually attached. -->
          <path d="M28.5 56 a5.5 5.5 0 0 0 11 0 z" fill="${ink}" stroke="${edge}" stroke-width="0.8"/>
          <path d="M68.5 56 a5.5 5.5 0 0 0 11 0 z" fill="${ink}" stroke="${edge}" stroke-width="0.8"/>
        </g>
      ` + close;
    default:
      return open + `<rect x="20" y="20" width="80" height="30" rx="2" fill="${paper}" stroke="${edge}"/>` + close;
  }
}

function render() {
  const _t0 = performance.now();
  renderStats(); renderTabs(); renderJobs();
  // The CEO Dashboard follows job changes too (the 1-minute refresh etc.).
  if (mode === 'dashboard' && typeof renderCeoDash === 'function') renderCeoDash();
  const _ms = performance.now() - _t0;
  if (_ms > 300) speedLog('Jobs list redraw', _ms, { detail: (typeof view !== 'undefined' ? view : '') + ' tab' });
}
function setView(v) {
  jobsMilFocus = null; jobsJobFocus = null;   // a tab click shows that tab again, not the one MIL group
  // Batch-print selection is a New Jobs / CTP feature — drop any ticks
  // when the user leaves both tabs so an accidental Print Selected can't
  // send stale ids that are no longer on screen.
  if (v !== 'new' && v !== 'ctp' && selectedNewJobIds.size) selectedNewJobIds.clear();
  // Stats don't change on a tab switch — skip renderStats() for snappier response.
  view=v; renderTabs(); renderJobs();
  if (v === 'done' || v === 'all') oldJobsFor(() => { if (view === v) renderJobs(); });   // old delivered jobs: jobs-paging.js
}
function setJobsViewMode() { jobsViewMode = 'compact'; renderJobs(); }   // Jobs list only (owner, 2026-10-27)
function setFilter(v) {
  filterText = v;
  renderJobs();
  if (v) oldJobsFor(() => { if (filterText === v) renderJobs(); });   // a search covers old jobs too
}
function setStageFilter(v) { filterStage=v; renderJobs(); }
function setClientFilter(v) { filterClient=v; renderJobs(); }
function setMachineFilter(v) { filterMachine=v; renderJobs(); }
function setPOFilter(v) {
  filterPO = v;
  if (v) oldJobsFor(() => { if (filterPO === v) setPOFilter(v); });   // finds old jobs once they're here
  // Smart PO search: find that job across all stages and auto-switch the tab
  if (v && jobs.length) {
    const poLower = String(v).trim().toLowerCase();
    const found = jobsAndOld().find(j => searchMatch(j.ref, poLower));
    if (found) {
      // Map the job to its correct tab view id
      let targetView = 'all';
      if (isInDesign(found))             targetView = 'design';
      else if (isNewJob(found))          targetView = 'new';
      else if (isCtpQueue(found))        targetView = 'ctp';
      else if (found.issuance_status === 'pending') targetView = 'pending';
      else if (isDone(found))            targetView = 'done';
      else if (isBlocked(found))         targetView = 'blocked';
      else if (isPmChecked(found))       targetView = 'billing';
      else if (isStorage(found))         targetView = 'storage';
      else if (isPartialDelivery(found) && (found.stage_index || 0) >= 6) targetView = 'partial';
      else                               targetView = 'active';
      view = targetView;
    }
  }
  renderJobs();
}
let _sfTimer = null, _poTimer = null;
function setFilterDebounced(v)   { clearTimeout(_sfTimer);  _sfTimer  = setTimeout(() => setFilter(v),   120); }
function setPOFilterDebounced(v) { clearTimeout(_poTimer);  _poTimer  = setTimeout(() => setPOFilter(v), 120); }
// Item Code box: filters the open tab; matches in other tabs get the "Go"
// buttons above the list (searchElsewhereHtml), like the main search.
let _codeTimer = null;
function setCodeFilter(v) { filterCode = v; renderJobs(); if (v) oldJobsFor(() => { if (filterCode === v) renderJobs(); }); }
function setCodeFilterDebounced(v) { clearTimeout(_codeTimer); _codeTimer = setTimeout(() => setCodeFilter(v), 120); }
// Batch No. box: same as Item Code - the open tab, with Go buttons for matches in other tabs.
let _batchTimer = null;
function setBatchFilter(v) { filterBatch = v; renderJobs(); if (v) oldJobsFor(() => { if (filterBatch === v) renderJobs(); }); }
function setBatchFilterDebounced(v) { clearTimeout(_batchTimer); _batchTimer = setTimeout(() => setBatchFilter(v), 120); }
// Paper box: filters the open tab by paper type / size / gsm / brand, or the cutting / offcut size - every word of
// what the PM types has to match. Matches in other tabs get the "Go" buttons like the other search boxes.
let _paperTimer = null;
function setPaperFilter(v) { filterPaper = v; renderJobs(); if (v) oldJobsFor(() => { if (filterPaper === v) renderJobs(); }); }
function setPaperFilterDebounced(v) { clearTimeout(_paperTimer); _paperTimer = setTimeout(() => setPaperFilter(v), 120); }

// Shade Cards toggle: '' = show everything, 'only' = show shade-card jobs.
// The dedicated toggle button in the toolbar drives this — one click ON,
// second click OFF, mirroring the Pending Stock button in inventory.
function toggleShadeCardFilter() {
  filterShadeCard = filterShadeCard === 'only' ? '' : 'only';
  renderJobs();
  if (filterShadeCard) oldJobsFor(() => { if (filterShadeCard) renderJobs(); });
}
// Over-issued warning (owner, 2026-10-24): shows only while a job has
// over-issued paper waiting for a decision. Click -> list of those jobs ->
// pick one to go to its tile, where Use in job / Add to Offcut / Send Back
// / Ignore sit.
function overIssuedJobs() { return jobs.filter(j => j && !j.deleted_at && hasOverIssuePending(j)); }
// A filter like Low Issuance (owner, 2026-11-19): click = only the over-issued jobs (All tab), click again = off.
let filterOverIssue = false;
function renderOverIssueAlert() {
  const btn = document.getElementById('over-issue-alert');
  if (!btn) return;
  const count = overIssuedJobs().length;
  if (!count && filterOverIssue) filterOverIssue = false;
  btn.style.display = count ? '' : 'none';
  const c = document.getElementById('over-issue-n'); if (c) c.textContent = count || '';
  btn.classList.toggle('is-on', !!filterOverIssue);
}
function toggleOverIssueFilter() {
  filterOverIssue = !filterOverIssue;
  if (filterOverIssue) filterLowIssue = false;
  if (filterOverIssue && view !== 'all') setView('all'); else renderJobs();
}
function openOverIssuedList() {
  const list = overIssuedJobs();
  if (!list.length) { notify('No over-issued jobs right now.'); renderOverIssueAlert(); return; }
  const rows = list.map(j => {
    const p = overIssuePending(j) || {};
    const pk = typeof p.total_packets === 'number' ? (Number.isInteger(p.total_packets) ? p.total_packets : p.total_packets.toFixed(2)) : (p.total_packets || '');
    return `<div onclick="goToOverIssuedJob(${j.id})" class="row-hover-red" style="display:flex;justify-content:space-between;gap:12px;align-items:center;padding:10px 12px;border:1px solid #fecaca;border-radius:8px;margin-bottom:8px;cursor:pointer;background:#fff;">
      <div><b>#${j.id}</b> <b>${esc(j.name || '')}</b><div style="font-size:12px;color:var(--text2);">${esc(j.client || '')}</div></div>
      <div style="color:#b91c1c;font-weight:700;white-space:nowrap;">&#9888; ${esc(String(pk))} ${esc(p.unit || 'packets')} over${p.challan_no ? `<div style="font-size:11px;font-weight:500;color:var(--text2);">challan ${esc(p.challan_no)}</div>` : ''}</div>
    </div>`;
  }).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:560px;">
    <h2>&#9888; Over-issued jobs (${list.length})</h2>
    ${rows}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
}
// Go to one job's tile: All tab, search set to its number, then scroll and flash.
// Go to one job on the Jobs tab (owner, 2026-11-20 - the Warnings panel): All tab, search = its number, the other
// toggle filters off, then scroll to its tile and flash it. A MIL job shows inside its group's tile.
function goToJobTile(id) {
  closeModal();
  jobsMilFocus = null; jobsJobFocus = null;
  filterShadeCard = ''; filterMil = false;
  try { filterLowIssue = false; filterOverIssue = false; filterPmChecked = false; filterStatCard = ''; } catch (e) { /* older page */ }
  filterText = String(id);
  const box = document.getElementById('search-input');
  if (box) box.value = String(id);
  if (view !== 'all') setView('all'); else render();
  setTimeout(() => {
    const j = (jobs || []).find(x => x && x.id === id);
    if (document.getElementById('cv-tile-' + id) || !(j && (j.stock_group_name || j.group_job_id))) { scrollToClientTile(id); return; }
    const el = document.querySelector('#jobs-list .group-card');
    if (!el) { scrollToClientTile(id); return; }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('cv-tile-jump-flash'); void el.offsetWidth; el.classList.add('cv-tile-jump-flash');
    setTimeout(() => el.classList.remove('cv-tile-jump-flash'), 1600);
  }, 60);
}
function goToOverIssuedJob(id) {
  closeModal();
  jobsMilFocus = null; jobsJobFocus = null;
  filterShadeCard = '';
  filterMil = false;
  filterText = String(id);
  const box = document.getElementById('search-input');
  if (box) box.value = String(id);
  if (view !== 'all') setView('all'); else renderJobs();
  setTimeout(() => scrollToClientTile(id), 60);
}
