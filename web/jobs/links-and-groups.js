// ── Linked Jobs (pairwise) ────────────────────────────────────────
// Two job cards for the same product placed at different times, printed
// together to save cost. Link is symmetric and one-off (a job can only
// have ONE partner at a time).
function linkSetMembers(j) {
  if (!j) return [];
  if (j.link_group_id) {
    return (jobs || []).filter(x => x && x.link_group_id === j.link_group_id).sort((a, b) => a.id - b.id);
  }
  if (j.linked_job_id) {
    const partner = (jobs || []).find(x => x && x.id === j.linked_job_id);
    return partner ? [j, partner].sort((a, b) => a.id - b.id) : [j];
  }
  return [];
}
function linkSetLabel(j) {
  const m = linkSetMembers(j);
  return m.length ? m.map(x => 'E-' + x.id).join(', ') : '';
}
async function openLinkJobPicker(jobId) {
  if (!canLinkJob()) return;
  const me = (jobs || []).find(x => x && x.id === jobId);
  const set = linkSetMembers(me);
  const val = await promptDialog({
    title: set.length ? `Add a job to this link set` : `Link Job E-${jobId} with…`,
    message: set.length
      ? `This set is ${linkSetLabel(me)}. Enter the number of the job to add (e.g. 85 or E-85) — it joins the same set, and they ship on one invoice.`
      : 'Enter the OTHER job\'s number (e.g. 85 or E-85). If that job is already in a set, this one joins it.',
    placeholder: 'e.g. 85',
    confirmText: set.length ? 'Add to set' : 'Link',
  });
  if (val === null) return;
  const m = String(val).match(/(\d+)/);
  if (!m) { notify('Enter a valid job number.'); return; }
  const targetId = parseInt(m[1], 10);
  if (targetId === jobId) { notify('A job can\'t be linked with itself.'); return; }
  showSaving(true);
  try {
    await api('POST', `/api/jobs/${jobId}/link`, { target_id: targetId });
    await loadJobs();
    closeModal();
    render();
    const after = linkSetLabel((jobs || []).find(x => x && x.id === jobId));
    notify(after ? `Link set: ${after}` : `Linked E-${jobId} with E-${targetId}`);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function unlinkJob(jobId) {
  const ok = await confirmDialog({
    title: 'Unlink this job?',
    message: (() => {
      const me = (jobs || []).find(x => x && x.id === jobId);
      const set = linkSetMembers(me);
      return set.length > 2
        ? `Takes E-${jobId} out of the link set (${linkSetLabel(me)}). The other jobs stay linked to each other. Delivery history already recorded stays intact.`
        : 'Removes the connection between both linked job cards. Delivery history already recorded stays intact.';
    })(),
    confirmText: 'Unlink',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('POST', `/api/jobs/${jobId}/unlink`);
    await loadJobs();
    closeModal();
    render();
    notify('Jobs unlinked');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Joint delivery — ONE challan number stamped across both linked jobs,
// each shipping its OWN cartons (no auto-splitting — the store keeper
// already knows each job's own ready quantity from QC/Pasting). Cartons
// fields pre-fill with each job's own remaining qty (booked − already
// shipped, falling back to its own ready-to-deliver total) as a starting
// point the user can adjust.
function openDeliverLinkedModal(jobId) {
  const job = jobs.find(x => x.id === jobId);
  if (!job || !job.linked_job_id) return;
  const partner = jobs.find(x => x.id === job.linked_job_id);
  if (!partner) { notify('Linked partner job not found — refresh and try again.'); return; }
  // Split weight: readyCartonsTotal first, fall back to unit cartonqty
  const splitWeight = (jb) => {
    const r = (typeof readyCartonsTotal === 'function' ? readyCartonsTotal(jb) : 0) || 0;
    if (r > 0) return r;
    return parseFloat(String(jb.cartonqty || '').replace(/[^0-9.]/g, '')) || 1;
  };
  const wA = splitWeight(job);
  const wB = splitWeight(partner);
  const wT = wA + wB;
  const rowHtml = (jb, prefix) => `
    <div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:10px;">
      <div style="font-weight:700;margin-bottom:8px;">E-${jb.id} &middot; ${esc(jb.name)}</div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Delivered UC Qty *</label>
          <input type="number" id="${prefix}-cartons" min="1" step="any" placeholder="auto from total" style="background:var(--bg2);">
        </div>
        <div class="form-group">
          <label class="form-label">PO No.</label>
          <input type="text" id="${prefix}-po" value="${esc(jb.ref || '')}">
        </div>
        <div class="form-group">
          <label class="form-label">Batch No.</label>
          <input type="text" id="${prefix}-batch" value="${esc(jb.bno || '')}">
        </div>
        ${hasPerm('job_btn_pricing', 'yes') ? `<div class="form-group">
          <label class="form-label">E-FBR No.</label>
          <input type="text" id="${prefix}-fbr" placeholder="e.g. 12345678901234">
        </div>` : ''}
      </div>
    </div>`;
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Deliver Linked Jobs</h2>
    <div style="margin-bottom:14px;">
      <label class="form-label" style="font-weight:700;font-size:13px;">Total Delivered UC Qty (both jobs) *</label>
      <input type="number" id="dl-total" min="1" step="any"
        style="width:100%;max-width:220px;font-size:16px;font-weight:700;border:2px solid #7c3aed;border-radius:6px;padding:6px 10px;"
        oninput="var t=parseFloat(this.value)||0,a=t?Math.round(t*${wA}/${wT}):0,b=t?t-a:0;var ea=document.getElementById('dl-a-cartons'),eb=document.getElementById('dl-b-cartons');if(ea)ea.value=t?a:'';if(eb)eb.value=t?b:'';">
    </div>
    ${rowHtml(job, 'dl-a')}
    ${rowHtml(partner, 'dl-b')}
    <div class="form-row">
      <div class="form-group"><label class="form-label">Date *</label><input type="date" id="dl-date" value="${new Date().toISOString().slice(0,10)}"></div>
      <div class="form-group"><label class="form-label">Invoice No. <span style="font-weight:400;color:var(--text2);">(shared)</span></label><input type="text" id="dl-challan" placeholder="e.g. INV-042"></div>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-delivery" onclick="submitDeliverLinked(${job.id}, ${partner.id})">Record Joint Delivery</button>
    </div>
  </div>`);
}
async function submitDeliverLinked(jobId, partnerId) {
  const cartonsA = ((document.getElementById('dl-a-cartons')||{}).value || '').trim();
  const cartonsB = ((document.getElementById('dl-b-cartons')||{}).value || '').trim();
  const poA      = ((document.getElementById('dl-a-po')||{}).value || '').trim();
  const poB      = ((document.getElementById('dl-b-po')||{}).value || '').trim();
  const batchA   = ((document.getElementById('dl-a-batch')||{}).value || '').trim();
  const batchB   = ((document.getElementById('dl-b-batch')||{}).value || '').trim();
  const fbrA     = ((document.getElementById('dl-a-fbr')||{}).value || '').trim();
  const fbrB     = ((document.getElementById('dl-b-fbr')||{}).value || '').trim();
  const date     = ((document.getElementById('dl-date')||{}).value || '').trim();
  const challan  = ((document.getElementById('dl-challan')||{}).value || '').trim();
  if (!parseFloat(cartonsA) || parseFloat(cartonsA) <= 0) { await alertDialog({ title: `E-${jobId}: enter cartons`, kind: 'warn' }); return; }
  if (!parseFloat(cartonsB) || parseFloat(cartonsB) <= 0) { await alertDialog({ title: `E-${partnerId}: enter cartons`, kind: 'warn' }); return; }
  if (!date) { await alertDialog({ title: 'Pick a delivery date', kind: 'warn' }); return; }
  showSaving(true);
  try {
    await api('POST', `/api/jobs/${jobId}/deliver-linked`, {
      challan_no: challan, date,
      entries: [
        { job_id: jobId,    cartons: cartonsA, po_no: poA, batch_no: batchA, fbr_no: fbrA },
        { job_id: partnerId, cartons: cartonsB, po_no: poB, batch_no: batchB, fbr_no: fbrB },
      ],
    });
    await loadJobs();
    const place = captureJobEditPlace();
    closeModal();
    render();
    notify('Joint delivery recorded for both jobs');
    setTimeout(() => { openEdit(jobId); restoreJobEditPlace(place); }, 50);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── Stock Groups ─────────────────────────────────────────────────────
// Named group tag for ongoing reprints of the same product. FIFO delivery
// drains oldest job first, spilling into newer ones automatically.

// Safe JS string for double-quoted onclick attributes — JSON.stringify then
// replace " with &quot; so the HTML attribute doesn't break.
function jsStr(s) { return JSON.stringify(String(s)).replace(/"/g, '&quot;'); }

function setGroupFilter(v) { filterGroup = v; renderJobs(); }

// Aggregate ready, in-process, and delivered cartons across a group.
function groupStats(groupJobs) {
  let ready = 0, inProcess = 0, delivered = 0;
  for (const j of groupJobs) {
    const si = j.stage_index || 0;
    const done = isDone(j);
    if (!done && si >= 6) {
      // At Ready or later — Pasting has finalized the qty. Only the
      // unshipped ready cartons are "ready"; anything else is either
      // already delivered or scrap (not in-process).
      ready += Math.max(0, readyCartonsTotal(j) - totalDeliveredCartons(j));
    } else if (!done && !isNewJob(j) && j.issuance_status !== 'pending' && si >= 1 && si <= 5) {
      // Still in production. QC can sign off Ready to Delivery Qty (or,
      // failing that, Pasting can save some cartons) before the job has
      // formally advanced to Ready — those are the "ready" segment and
      // the rest is in-process. Without either, the whole booked qty is
      // in-process. Not restricted to si===5 (Pasting) specifically —
      // QC's figure can land earlier, same as isPartialReady checks.
      const booked = parseFloat(String(j.cartonqty || '').replace(/[^0-9.]/g, '')) || 0;
      if (isPartialReady(j)) {
        const readyQty = earlyReadyTotal(j);
        ready     += Math.max(0, readyQty - totalDeliveredCartons(j));
        inProcess += Math.max(0, booked - readyQty);
      } else {
        inProcess += booked;
      }
    }
    delivered += totalDeliveredCartons(j);
  }
  return { ready, inProcess, delivered };
}

// ── Stock Group tile ─────────────────────────────────────────────────
// The group tile is a normal job tile rendered from the *representative*
// job — the same renderer produces the same stages, ribbon, animation,
// facts row, and (in Track view) machine SVG. Only the header id and
// the actions column are swapped so the tile reads as an aggregate:
//   - #ID  →  purple GROUP badge with the group name
//   - Aggregate READY / IN PROCESS / DELIVERED chips added alongside
//   - Actions row →  Edit / View, Duplicate, View Jobs, Deliver
//
// Representative job (whose stage/animation the tile shows):
//   oldest job that is still in production (stage < 6, not delivered).
//   Once that job reaches Ready to Deliver, the next-oldest in-progress
//   job takes over. Falls back to the newest job when all members are
//   Ready/Delivered.
function groupRepresentative(groupJobs) {
  const byOldest = [...groupJobs].sort((a, b) => a.id - b.id);
  const inProgress = byOldest.find(j => !isDone(j) && (j.stage_index || 0) < 6);
  if (inProgress) return inProgress;
  return byOldest[byOldest.length - 1] || byOldest[0];
}

// Group badges — replace the #ID span in a normal tile header.
// GROUP chip is name-less: the product name is already the .tile-name
// / .job-name right below the badges, so repeating it in the chip was
// just clutter. DELIVERED chip uses the same amber palette as the
// partial-delivery segment chip so shipped totals read consistently
// across the app.
function groupStatChipsHtml(stats) {
  const r = stats.ready > 0     ? `<span class="badge" style="background:#16a34a;color:#fff;font-weight:800;letter-spacing:0.04em;white-space:nowrap;">READY - ${stats.ready.toLocaleString()}</span> ` : '';
  const p = stats.inProcess > 0 ? `<span class="badge" style="background:#2563eb;color:#fff;font-weight:800;letter-spacing:0.04em;white-space:nowrap;">IN PROCESS - ${stats.inProcess.toLocaleString()}</span> ` : '';
  const d = stats.delivered > 0 ? `<span class="badge" style="background:var(--bf-delivered);color:var(--bf-delivered-text);font-weight:800;letter-spacing:0.04em;white-space:nowrap;">DELIVERED - ${stats.delivered.toLocaleString()}</span> ` : '';
  return p + r + d;
}
function groupBadgesHtml(groupName, stats, groupId) {
  const g = `<span class="badge" style="background:#7c3aed;color:#fff;font-weight:700;" title="${esc(groupName)}">GROUP</span>`;
  // The product's MIL tick is off (owner, 2026-12-24): its new jobs are normal; these stay MIL until delivered.
  const ent = groupId ? stockGroupById(groupId) : null;
  const off = ent && ent.mil_on === false ? ` <span class="badge" style="background:#f3f4f6;color:#6b7280;font-weight:700;" title="The product's MIL tick is off (Products tab) - its new jobs are normal jobs; the jobs here stay MIL until delivered">MIL off</span>` : '';
  return g + off + ' ' + groupStatChipsHtml(stats);
}

// Group actions — replace the actions block in a normal tile.
// containerClass matches what the underlying renderer uses:
//   compact row  →  "job-actions"
//   card / Track →  "tile-actions"
function groupActionsHtml(groupName, reprId, latestId, count, hasReady, containerClass, groupId) {
  const gName = jsStr(groupName);
  // Prefer the group-entity Edit + Duplicate flow (per owner: dedicated
  // group edit page, duplicate from group into new sub job). Fall back
  // to the legacy per-member Edit / duplicate when the group hasn't
  // been migrated to an entity yet (groupId undefined).
  // No job card on the group (owner, 2026-12-24): the product and its latest job card hold the details. Edit Group =
  // the MIL's own bits (MIL Qty, Code, shown to the client); Duplicate = a new job card from the product's latest job
  // card, which joins this MIL while the product's MIL tick is on.
  const editBtn = groupId
    ? `<button class="btn btn-sm ceo-hide" onclick="openGroupEdit(${groupId})" title="MIL Qty, Code and whether the client sees it - the job card details are the product's (Products tab)">Edit Group</button>`
    : `<button class="btn btn-sm" onclick="openEdit(${reprId})" title="Open the current representative job">Edit / View</button>`;
  const dupBtn = `<button class="btn btn-sm ceo-hide" onclick="createNextJobInGroup(${gName},${latestId})" title="A new job card from the product's latest job card - it joins this MIL while the product's MIL tick is on (Products tab)">Duplicate</button>`;
  return `<div class="${containerClass}">
    ${editBtn}
    <button class="btn btn-sm" onclick="openGroupJobsModal(${gName})" title="See every job in this group">View Jobs (${count})</button>
    ${dupBtn}
  </div>`;
}

// Yellow bottom-right Record Delivery for a group tile — always shown
// (even when ready qty is zero, so users can see the button and get a
// meaningful error message if there's nothing to ship yet, rather than
// wondering why the button disappeared).
function groupRecordDeliveryHtml(groupName) {
  if (!canRecordDelivery()) return '';
  const gName = jsStr(groupName);
  return `<div class="tile-record-delivery" style="display:flex;justify-content:flex-end;margin-top:4px;">
    <button class="btn btn-sm ceo-hide finance-allow bf-delivery" style="font-weight:700;" onclick="openDeliverGroupModal(${gName})" title="Record a delivery — FIFO across the group, oldest job ships first">Record Delivery</button>
  </div>`;
}

// Track (card) view — render the representative job as a full card,
// then swap the whole tile-head (drops the per-job stage badge that
// was color-clashing with the purple GROUP chip) and the tile-actions
// (drops the ⋯ menu). Everything else — name, machine SVG animation,
// stages ribbon, facts, side panel — stays exactly as the normal tile.
// The line on a MIL group tile shown by a search: which member(s) matched,
// each opening its own job card, and how many jobs the MIL holds. Without
// it the searched job would seem missing - the tile shows the group.
function milSearchHitHtml(hitIds, groupJobs) {
  const ids = [...new Set((hitIds || []).filter(id => groupJobs.some(j => j.id === id)))].sort((a, b) => a - b);
  if (!ids.length) return '';
  const links = ids.map(id => `<a href="#" onclick="event.preventDefault(); event.stopPropagation(); openEdit(${id})" title="Open Job E-${id}" style="color:inherit;font-weight:800;text-decoration:underline;text-underline-offset:2px;">E-${id}</a>`).join(', ');
  return `<div class="mil-search-hit" style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:-2px 0 8px;padding:4px 10px;background:#f5f3ff;border:1px solid #ddd6fe;border-radius:8px;font-size:12px;color:#4c1d95;">Your search matches ${links} <span style="color:#6d28d9;">&middot; part of this MIL (${groupJobs.length} job${groupJobs.length === 1 ? '' : 's'})</span></div>`;
}
// Puts the search line just inside a tile's outer div.
function withMilSearchHit(html, hitIds, groupJobs) {
  const line = milSearchHitHtml(hitIds, groupJobs);
  return line ? html.replace(/^(\s*<div\b[^>]*>)/, `$1${line}`) : html;
}
function renderGroupTile(groupName, groupJobs, hitIds) {
  if (!groupJobs.length) return '';
  const stats = groupStats(groupJobs);
  const repr = groupRepresentative(groupJobs);
  const latestId = Math.max(...groupJobs.map(j => j.id));
  const badges = groupBadgesHtml(groupName, stats, (groupJobs.find(j => j && j.group_job_id) || {}).group_job_id || null);
  // Look up the group entity via any member's group_job_id so the
  // Edit / New-Sub-Job buttons route to the group-entity flow when
  // available; falls back to legacy per-member Edit otherwise.
  const groupId = (groupJobs.find(j => j && j.group_job_id) || {}).group_job_id || null;
  const actions = groupActionsHtml(groupName, repr.id, latestId, groupJobs.length, stats.ready > 0, 'tile-actions', groupId);
  const recordDelivery = groupRecordDeliveryHtml(groupName);
  // Tile identity (product / client / code / PO Qty / specs / coatings)
  // must read from the GROUP entity, never from the seed sub job.
  // Runtime state (stages / log / deliveries / inventory) still comes
  // from repr so the stage ribbon and machine badge animate correctly.
  const groupEntForSource = groupId ? stockGroupById(groupId) : null;
  const tpl = (groupEntForSource && groupEntForSource.template && typeof groupEntForSource.template === 'object') ? groupEntForSource.template : {};
  const newest = groupJobs.reduce((a, b) => (b.id > a.id ? b : a), groupJobs[0]);
  const displaySource = groupEntForSource ? {
    ...repr,
    name:    (groupEntForSource.product || tpl.name || repr.name),
    client:  (groupEntForSource.client || tpl.client || repr.client),
    jobcode: (groupEntForSource.jobcode || tpl.jobcode || repr.jobcode || ''),
    qty:     (groupEntForSource.po_qty || ''),   // MIL Qty
    // The details of its newest job card (owner, 2026-12-24 - no job card on the group).
    size:    (newest.size || repr.size || ''),
    paper:   (newest.paper || repr.paper || ''),
    coatings: Array.isArray(newest.coatings) ? newest.coatings : (Array.isArray(repr.coatings) ? repr.coatings : []),
    ref: '',
    bno: '',
  } : repr;
  let html = renderJobCard(displaySource, { isGroupTile: true, groupChips: groupChipsHtml(groupJobs) })
    // .tile-head content is a flat sequence of spans / small labels — no
    // nested divs — so a lazy match to the first </div> is safe here.
    .replace(/<div class="tile-head">[\s\S]*?<\/div>/, `<div class="tile-head">${badges}</div>`)
    // .tile-actions wraps a <details class="job-more"> whose inner
    // <div class="job-more-menu"> has its own </div>. renderJobCard may
    // also emit a Record Delivery button AFTER </details> and before
    // the tile-actions closing </div>, so anchor on </details> then
    // lazily consume anything up to the next </div>.
    .replace(/<div class="tile-actions">[\s\S]*?<\/details>[\s\S]*?<\/div>/, actions)
    // Purple top border marker
    .replace('class="job-tile ', 'class="job-tile group-card ');
  // Bottom Record Delivery — replace whatever came from the seed's
  // tile-actions Record Delivery button (single-job ledger) with the
  // group's FIFO version. If the seed wasn't delivery-eligible (no
  // button in tile-actions), inject the group's before the tile-close.
  // Track view's Record Delivery is INSIDE .tile-actions (already
  // replaced above), so we always inject here.
  if (recordDelivery) {
    const lastClose = html.lastIndexOf('</div>');
    html = html.slice(0, lastClose) + recordDelivery + '\n  </div>';
  }
  return withMilSearchHit(html, hitIds, groupJobs);
}

// Compact (Jobs) view — same idea, different container classes.
function renderGroupTileCompact(groupName, groupJobs, hitIds) {
  if (!groupJobs.length) return '';
  const stats = groupStats(groupJobs);
  const repr = groupRepresentative(groupJobs);
  const latestId = Math.max(...groupJobs.map(j => j.id));
  const badges = groupBadgesHtml(groupName, stats, (groupJobs.find(j => j && j.group_job_id) || {}).group_job_id || null);
  const groupId = (groupJobs.find(j => j && j.group_job_id) || {}).group_job_id || null;
  const actions = groupActionsHtml(groupName, repr.id, latestId, groupJobs.length, stats.ready > 0, 'job-actions', groupId);
  const recordDelivery = groupRecordDeliveryHtml(groupName);
  // Same displaySource pattern as renderGroupTile — read identity from
  // the group entity so PO Qty / product / client / code match what
  // the user set on the group, not on any sub job.
  const groupEntForSource = groupId ? stockGroupById(groupId) : null;
  const tpl = (groupEntForSource && groupEntForSource.template && typeof groupEntForSource.template === 'object') ? groupEntForSource.template : {};
  const newest = groupJobs.reduce((a, b) => (b.id > a.id ? b : a), groupJobs[0]);
  const displaySource = groupEntForSource ? {
    ...repr,
    name:    (groupEntForSource.product || tpl.name || repr.name),
    client:  (groupEntForSource.client || tpl.client || repr.client),
    jobcode: (groupEntForSource.jobcode || tpl.jobcode || repr.jobcode || ''),
    qty:     (groupEntForSource.po_qty || ''),   // MIL Qty
    // The details of its newest job card (owner, 2026-12-24 - no job card on the group).
    size:    (newest.size || repr.size || ''),
    paper:   (newest.paper || repr.paper || ''),
    coatings: Array.isArray(newest.coatings) ? newest.coatings : (Array.isArray(repr.coatings) ? repr.coatings : []),
    ref: '',
    bno: '',
  } : repr;
  let html = renderJobRowCompact(displaySource, { isGroupTile: true, groupChips: groupChipsHtml(groupJobs) })
    // .job-id-row content is flat spans only.
    .replace(/<div class="job-id-row">[\s\S]*?<\/div>/, `<div class="job-id-row">${badges}</div>`)
    // .job-actions contains only <button> children.
    .replace(/<div class="job-actions">[\s\S]*?<\/div>/, actions)
    .replace('class="job-card ', 'class="job-card group-card ');
  // Bottom Record Delivery — the normal compact tile puts pipeline +
  // tile-record-delivery in a single flex row. Replace only the inner
  // tile-record-delivery content so the flex row stays intact.
  const groupDelivBtn = seeBtn('job_btn_record_delivery')
    ? `<div class="tile-record-delivery" style="flex:0 0 auto;"><button class="btn btn-sm ceo-hide finance-allow bf-delivery" style="font-weight:700;" onclick="openDeliverGroupModal(${jsStr(groupName)})" title="Record a delivery — FIFO across the group, oldest job ships first">Record Delivery</button></div>`
    : '';
  if (/<div class="tile-record-delivery"/.test(html)) {
    // Match only the .tile-record-delivery block itself — the seed's
    // outer <div style="display:flex...pipeline row..."> closing </div>
    // must stay intact, else every subsequent tile in the list nests
    // inside the pipeline row and renders squeezed.
    html = html.replace(/<div class="tile-record-delivery"[\s\S]*?<\/div>/, groupDelivBtn ? groupDelivBtn : '');
  } else if (groupDelivBtn) {
    // Inject before the closing </div> of the pipeline flex row
    const pipelineRowEnd = html.lastIndexOf('</div>', html.lastIndexOf('</div>') - 1);
    html = html.slice(0, pipelineRowEnd) + groupDelivBtn + html.slice(pipelineRowEnd);
  }
  return withMilSearchHit(html, hitIds, groupJobs);
}

// ── Group entity (stock_groups) — dedicated edit + duplicate flow ─────
// The group is a first-class row with its OWN client / product / specs
// / po_qty, independent of any sub job. Editing the group updates
// only the group row — existing sub jobs keep whatever they have.
// Duplicate-into-job seeds a new sub job pre-filled from the group.
function openGroupEdit(groupId) {
  if (!canEditJob()) { notify('Only Admin / Production Manager can edit groups.'); return; }
  const g = stockGroupById(groupId);
  if (!g) {
    // Bug 5 fix — group is missing from the loaded list (deleted, or
    // never fully loaded). Fall back to the legacy per-member Edit
    // via the oldest sub job so the button still does something
    // useful instead of dead-ending on a scary error toast.
    const anySub = (jobs || []).find(j => j && j.group_job_id === groupId && !j.deleted_at);
    if (anySub) {
      notify('Group entity not available — opening a sub job instead.');
      try { openEdit(anySub.id); } catch { notify('Could not open sub job.'); }
      return;
    }
    notify('Group not loaded — refresh and try again.');
    return;
  }
  // No job card on the group (owner, 2026-12-24: "we do need the MIL group tile but not the job card inside it"): the
  // product and its latest job card hold the details. Edit Group is the MIL's own bits only - MIL Qty, Code, and
  // whether the client sees it. Its MIL tick is on the product (Products tab).
  const onTxt = g.mil_on === false
    ? `<b style="color:#6b7280;">MIL is off</b> for this product - its new jobs are normal jobs. The jobs here stay MIL until delivered.`
    : `<b style="color:#6d28d9;">MIL is on</b> - every new job of this product joins this MIL.`;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:460px;">
    <h2 style="margin:0 0 4px;">${esc(g.product || '')}</h2>
    <div style="font-size:12px;color:var(--text2);margin-bottom:12px;">${onTxt} The job card details (paper, size, colours, plates ...) come from the product's latest job card - change them there or on the product (Products tab), where the MIL tick is too.</div>
    <div class="form-group"><label class="form-label">MIL Qty</label>
      <input type="text" id="ge-qty" inputmode="numeric" value="${esc(g.po_qty || '')}" placeholder="e.g. 100000" style="width:100%;padding:8px;border-radius:6px;border:1px solid var(--border);box-sizing:border-box;"></div>
    <div class="form-group"><label class="form-label">Code</label>
      <input type="text" id="ge-code" value="${esc(g.jobcode || '')}" placeholder="item code" style="width:100%;padding:8px;border-radius:6px;border:1px solid var(--border);box-sizing:border-box;"></div>
    <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;margin:4px 0 6px;"><input type="checkbox" id="ge-visible" ${g.client_visible ? 'checked' : ''} style="width:16px;height:16px;"> Show this MIL to the client</label>
    <div class="modal-actions">
      ${seeBtn('job_btn_edit') ? `<button class="btn btn-danger" onclick="deleteStockGroup(${groupId})" style="margin-right:auto;" title="Only an empty group can be deleted">Delete Group</button>` : ''}
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveGroupEdit(${groupId})">Save</button>
    </div>
  </div>`);
}
async function saveGroupEdit(groupId) {
  const v = id => String((document.getElementById(id) || {}).value || '').trim();
  const body = { po_qty: v('ge-qty') || null, jobcode: v('ge-code') || null, client_visible: !!(document.getElementById('ge-visible') || {}).checked };
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/stock-groups/${groupId}`, body);
    const idx = stockGroups.findIndex(g => g && g.id === updated.id);
    if (idx >= 0) stockGroups[idx] = updated; else stockGroups.push(updated);
    if (typeof loadJobs === 'function') await loadJobs();   // the Code / client view went onto its job cards
    closeModal();
    notify('Group saved');
    render();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function deleteStockGroup(groupId) {
  const g = stockGroupById(groupId);
  if (!g) return;
  // Owner rule: group only deletable when empty. Pre-flight the sub-
  // job count locally so we can bail with a friendly message before
  // hitting the server (which enforces the same rule).
  const activeMembers = (jobs || []).filter(j => j && j.group_job_id === groupId && !j.deleted_at);
  if (activeMembers.length > 0) {
    await alertDialog({
      title: `Can't delete group "${g.product}"`,
      message: `It still has ${activeMembers.length} sub job${activeMembers.length === 1 ? '' : 's'}. Delete or unlink every sub job first, then try again.`,
      kind: 'warn',
    });
    return;
  }
  const ok = await confirmDialog({
    title: `Delete group "${g.product}"?`,
    message: `This empty group will be permanently removed from the list.`,
    danger: true,
    confirmText: 'Delete Group',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/stock-groups/${groupId}`);
    stockGroups = stockGroups.filter(g => g && g.id !== groupId);
    closeModal();
    notify('Group deleted');
    render();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Duplicate FROM group — mirrors the normal "Duplicate" job flow.
// Opens a NEW JOB CARD modal pre-filled from the group's template.
// Nothing is saved until the user clicks Create & Print — cancelling
// leaves no stray sub job behind (owner rule).
function duplicateGroupIntoJob(groupId) {
  if (!canDuplicateJob()) { notify('Only Admin / Production Manager can create sub jobs.'); return; }
  const g = stockGroupById(groupId);
  if (!g) return;
  const tpl = (g.template && typeof g.template === 'object') ? g.template : {};
  const specs = g.specs || {};
  const today = localDateISO();
  const seedParts = (tpl.particulars && typeof tpl.particulars === 'object') ? tpl.particulars : {};
  const template = {
    // No id → jobForm treats this as a brand-new job; save fires POST /api/jobs
    id: undefined,
    name: tpl.name || g.product || '',
    client: tpl.client || g.client || '',
    jobcode: tpl.jobcode || g.jobcode || '',
    ref: '',                 // PO No. — different each order
    bno: '',                 // Batch No. — different each order
    dateissued: today,       // today, not the seed's date
    deadline: '',            // fresh per sub job
    qty: tpl.qty || g.po_qty || '',
    size: tpl.size || specs.size || '',
    ups: tpl.ups || '',
    sheets: tpl.sheets || '',
    paper: tpl.paper || specs.paper || '',
    machine: tpl.machine || '',
    cartonqty: tpl.cartonqty || '',
    priority: tpl.priority || 'Normal',
    mfgdate: tpl.mfgdate || '',
    expdate: tpl.expdate || '',
    mrp: tpl.mrp || '',
    notes: '',               // per-sub notes only
    coatings: Array.isArray(tpl.coatings) ? tpl.coatings.slice() : [],
    inventory_item_id: tpl.inventory_item_id || null,
    cut_size: tpl.cut_size || null,
    offcut_size: tpl.offcut_size || null,
    is_shade_card: !!tpl.is_shade_card,
    // client_visible follows the group's visibility so the sub inherits.
    client_visible: !!g.client_visible,
    particulars: {
      cutting_size_gsm: seedParts.cutting_size_gsm || '',
      quantity_of_packets: seedParts.quantity_of_packets || '',
      sheet_cut: seedParts.sheet_cut || '1/1',
      artworks_matter_approval: seedParts.artworks_matter_approval || {},
      shade_card: seedParts.shade_card || {},
      inside_leaflet: seedParts.inside_leaflet || {},
      plates: seedParts.plates || {},
      no_of_colors: seedParts.no_of_colors || {},
      special_colors: Array.isArray(seedParts.special_colors) ? JSON.parse(JSON.stringify(seedParts.special_colors)) : [],
      secondary_paper: seedParts.secondary_paper || null,
      third_paper: seedParts.third_paper || null,
    },
    // Not read by jobForm — carried through so getFormData picks it up
    // via the hidden #f-group-job-id input we render below.
    group_job_id: groupId,
  };
  openModal(`<div class="modal modal-card" onclick="event.stopPropagation()">
    <h2 style="text-align:center;letter-spacing:1px;">NEW JOB CARD <span style="font-size:12px;color:var(--text2);text-transform:none;letter-spacing:normal;font-weight:400;">&middot; duplicating from group "${esc(g.product || '')}"</span></h2>
    <input type="hidden" id="f-group-job-id" value="${groupId}">
    ${jobForm(template)}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveAdd()">Create &amp; Print</button>
    </div>
  </div>`);
  updateStockHint();
  if (typeof updateStockHint2 === 'function') updateStockHint2();
  if (typeof updateStockHint3 === 'function') updateStockHint3();
  renderCutPreview();
  if (typeof initSpecialsEditor === 'function') initSpecialsEditor();
}
// Open a fresh Create Group modal with empty fields.
function openGroupCreate() {
  if (!canCreateMil()) { notify('Only Admin / Production Manager can create groups.'); return; }
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>New Group</h2>
    <div style="font-size:12px;color:var(--text2);margin:-4px 0 12px;">
      A group is a shared template for repeat orders of the same product. Sub jobs are created by clicking Duplicate on the group tile.
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Product Name *</label>
        <input type="text" id="g-product" placeholder="e.g. mobicam inj 20mg 5-s">
      </div>
      <div class="form-group"><label class="form-label">Client / Company</label>
        <input type="text" id="g-client" placeholder="e.g. global pharma">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Code (jobcode)</label>
        <input type="text" id="g-jobcode" placeholder="e.g. 0531-101">
      </div>
      <div class="form-group"><label class="form-label">PO Qty (standing quantity to hold)</label>
        <input type="text" id="g-po-qty" placeholder="e.g. 20000">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Size</label>
        <input type="text" id="g-size" placeholder="e.g. 20x30">
      </div>
      <div class="form-group"><label class="form-label">GSM</label>
        <input type="text" id="g-gsm" placeholder="e.g. 210">
      </div>
      <div class="form-group"><label class="form-label">Paper Type</label>
        <input type="text" id="g-paper" placeholder="e.g. bleach board">
      </div>
    </div>
    <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;margin-top:4px;">
      <input type="checkbox" id="g-client-visible" style="width:14px;height:14px;">
      Show group to client
    </label>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveGroupCreate()">Create Group</button>
    </div>
  </div>`);
}
async function saveGroupCreate() {
  const body = {
    product: (document.getElementById('g-product')||{}).value?.trim() || '',
    client:  (document.getElementById('g-client')||{}).value?.trim() || '',
    jobcode: (document.getElementById('g-jobcode')||{}).value?.trim() || '',
    po_qty:  (document.getElementById('g-po-qty')||{}).value?.trim() || '',
    specs: {
      size:  (document.getElementById('g-size')||{}).value?.trim() || '',
      gsm:   (document.getElementById('g-gsm')||{}).value?.trim() || '',
      paper: (document.getElementById('g-paper')||{}).value?.trim() || '',
    },
    client_visible: !!(document.getElementById('g-client-visible')||{}).checked,
  };
  if (!body.product) { await alertDialog({ title: 'Product name is required', kind: 'warn' }); return; }
  showSaving(true);
  try {
    const created = await api('POST', '/api/stock-groups', body);
    stockGroups.push(created);
    closeModal();
    notify(`Group "${created.product}" created`);
    render();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── View All Jobs modal ───────────────────────────────────────────────
// Renders every member job as a full job tile — identical to what the
// user sees in the flat Jobs list (stages ribbon, Edit/View, History,
// Duplicate, Link, Print, Block, Delete, Process-to-stage buttons, etc.).
// A per-tile "Remove from Group" chip sits above each card so users can
// take a job out of the group without leaving the modal.
function openGroupJobsModal(groupName) {
  const groupJobs = jobs.filter(j => j && j.stock_group_name === groupName).sort((a, b) => b.id - a.id);
  if (!groupJobs.length) { notify('No jobs found for this group'); return; }
  const stats = groupStats(groupJobs);
  const gName = jsStr(groupName);
  // Pick the SAME renderer the main list is currently using so the
  // modal tiles are visually identical to what the user sees behind the
  // modal. Track view => renderJobCard (animated clock). Jobs view =>
  // renderJobRowCompact (dense row, no animation).
  const useCards = (typeof jobsView !== 'undefined' && jobsView === 'cards');
  const perJob = useCards ? renderJobCard : renderJobRowCompact;
  const tiles = groupJobs.map(j => {
    const removeChip = seeBtn('job_btn_edit')
      ? `<div style="display:flex;justify-content:flex-end;margin-bottom:-4px;">
          <button class="btn btn-sm ceo-hide bf-delete-strong" onclick="removeJobFromGroup(${j.id},${gName})" title="Take this job out of the group (job itself is not deleted)">&minus; Remove from Group</button>
         </div>`
      : '';
    return `<div style="margin-bottom:12px;">${removeChip}${perJob(j)}</div>`;
  }).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:1200px;width:calc(100vw - 40px);max-height:calc(100vh - 40px);max-height:calc(100dvh - 40px);display:flex;flex-direction:column;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px;flex:0 0 auto;">
      <div>
        <h2 style="margin:0 0 4px;">${esc(groupName)}</h2>
        <div style="font-size:12px;color:var(--text2);">
          ${groupJobs.length} job${groupJobs.length===1?'':'s'}
          ${stats.ready > 0 ? ` &middot; <span style="color:#166534;font-weight:600;">Ready: ${stats.ready.toLocaleString()}</span>` : ''}
          ${stats.inProcess > 0 ? ` &middot; <span style="color:#1e40af;font-weight:600;">In-process: ${stats.inProcess.toLocaleString()}</span>` : ''}
          ${stats.delivered > 0 ? ` &middot; <span style="color:var(--text2);">Delivered: ${stats.delivered.toLocaleString()}</span>` : ''}
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">
        ${seeBtn('job_btn_edit') ? `<button class="btn btn-sm ceo-hide" onclick="openAddExistingToGroupModal(${gName})">+ Add Existing Job</button>` : ''}
        <button class="btn btn-sm" onclick="closeModal()">Close</button>
      </div>
    </div>
    <div class="${useCards ? 'jobs-list--cards' : ''}" style="flex:1 1 auto;overflow-y:auto;padding-right:6px;">
      ${tiles}
    </div>
  </div>`);
}

// ── FIFO Group Delivery modal ─────────────────────────────────────────
function openDeliverGroupModal(groupName) {
  if (!canRecordDelivery()) return;
  const groupJobs = jobs.filter(j => j && j.stock_group_name === groupName).sort((a, b) => a.id - b.id);
  const available = groupJobs.filter(j => {
    const si = j.stage_index || 0;
    return !isDone(j) && si >= 6;
  }).map(j => {
    const avail = Math.max(0, readyCartonsTotal(j) - totalDeliveredCartons(j));
    return { j, avail };
  }).filter(x => x.avail > 0);
  const totalAvail = available.reduce((s, x) => s + x.avail, 0);
  // Deliver from (owner, 2026-11-17; several jobs 2026-11-18): every job oldest first, or tick the jobs - oldest
  // first among the ticked ones.
  const rowCss = 'display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text2);padding:3px 0;cursor:pointer;';
  const availRows = available.length
    ? `<label style="${rowCss}"><input type="checkbox" id="dg-fifo-all" checked onchange="dgFromAllChanged(this.checked)"> <b style="color:#5b21b6;">All jobs, oldest first (FIFO)</b></label>
       <div style="font-size:10.5px;color:var(--text2);margin:1px 0 2px 22px;">or tick only the jobs to deliver from - oldest of them first</div>`
      + available.map(x => `<label style="${rowCss}padding-left:14px;"><input type="checkbox" class="dg-from" value="${x.j.id}" data-avail="${x.avail}" onchange="dgFromChanged()"> E-${x.j.id} · ${esc(x.j.name)}: <b>${x.avail.toLocaleString()} available</b></label>`).join('')
    : `<div style="font-size:11px;color:#dc2626;padding:1px 0;">No jobs at Ready to Deliver — advance a job there first.</div>`;
  const gName = jsStr(groupName);
  // Finance's invoicing fields (Cartons/Packets, E-FBR, MSI, Rate, Sale Tax) show only for holders of job_btn_pricing.
  const showPricing = hasPerm('job_btn_pricing', 'yes');
  const firstStd = available.length ? productRateFor(available[0].j.name) : null;
  const firstEff = available.length ? effectiveRate(available[0].j) : null;
  const ratePrefill = firstStd !== null ? firstStd : (firstEff ? firstEff.value : '');
  const taxPrefill = (available.length && available[0].j.tax_pct !== null && available[0].j.tax_pct !== undefined && available[0].j.tax_pct !== '') ? available[0].j.tax_pct : 18;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:520px;">
    <h2 style="margin:0 0 4px;">Deliver from Group</h2>
    <div style="font-size:12px;color:#5b21b6;font-weight:600;margin-bottom:10px;">${esc(groupName)}</div>
    <div style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:8px;padding:8px 10px;margin-bottom:12px;">
      <div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#5b21b6;margin-bottom:4px;">Deliver from</div>
      ${availRows}
      ${totalAvail > 0 ? `<div id="dg-avail-line" data-total="${totalAvail}" style="margin-top:4px;font-size:11px;font-weight:700;color:#166534;">Total available: ${totalAvail.toLocaleString()} unit cartons</div>` : ''}
    </div>
    ${showPricing ? `
    <div class="form-row">
      <div class="form-group"><label class="form-label">Total Delivered UC Qty *</label><input type="number" id="dg-cartons" min="0" style="width:100%;"></div>
      <div class="form-group"><label class="form-label">Carton Shipper</label><input type="number" id="dg-cp" min="0" step="any" title="Total for this delivery — split across the jobs in proportion to the unit cartons each one ships." style="width:100%;"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Date *</label><input type="date" id="dg-date" value="${new Date().toISOString().slice(0,10)}"></div>
      <div class="form-group"><label class="form-label">Invoice No.</label><input type="text" id="dg-notes"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">PO No.</label><input type="text" id="dg-po" list="po-dl-deliv" onfocus="if (typeof poFillPick === 'function') poFillPick([${available.map(x => x.j.id).join(',')}])"></div>
      <div class="form-group"><label class="form-label">Batch No.</label><input type="text" id="dg-batch"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">E-FBR No.</label><input type="text" id="dg-fbr"></div>
      <div class="form-group"><label class="form-label">MSI No.</label><input type="text" id="dg-msi"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Rate / Carton</label><input type="number" id="dg-rate" min="0" step="any" value="${esc(String(ratePrefill))}" title="Pre-filled from the first job's rate, or the Product Rate tab. Applies to every job in this delivery." style="width:100%;"></div>
      <div class="form-group"><label class="form-label">Sale Tax %</label><input type="number" id="dg-tax" min="0" step="any" value="${esc(String(taxPrefill))}" style="width:100%;"></div>
    </div>
    ` : `
    <div class="form-row">
      <div class="form-group"><label class="form-label">Total Delivered UC Qty *</label><input type="number" id="dg-cartons" min="0" style="width:100%;"></div>
      <div class="form-group"><label class="form-label">Date *</label><input type="date" id="dg-date" value="${new Date().toISOString().slice(0,10)}"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">PO No.</label><input type="text" id="dg-po" list="po-dl-deliv" onfocus="if (typeof poFillPick === 'function') poFillPick([${available.map(x => x.j.id).join(',')}])"></div>
      <div class="form-group"><label class="form-label">Batch No.</label><input type="text" id="dg-batch"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Invoice No.</label><input type="text" id="dg-notes"></div>
    </div>
    `}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-delivery" onclick="submitGroupDelivery(${gName})">Record Delivery</button>
    </div>
  </div>`);
}
// The ticked "Deliver from" jobs: { ids, avail } or null for every job oldest first.
function dgFromPicked() {
  const ticked = [...document.querySelectorAll('input.dg-from:checked')];
  return ticked.length ? { ids: ticked.map(r => Number(r.value)), avail: ticked.reduce((a, r) => a + (Number(r.dataset.avail) || 0), 0) } : null;
}
function dgFromAllChanged(on) {
  if (on) document.querySelectorAll('input.dg-from').forEach(cb => { cb.checked = false; });
  else if (!dgFromPicked()) { const all = document.getElementById('dg-fifo-all'); if (all) all.checked = true; }   // nothing ticked = all jobs
  dgFromChanged();
}
function dgFromChanged() {
  const p = dgFromPicked();
  const all = document.getElementById('dg-fifo-all');
  if (all) all.checked = !p;
  const line = document.getElementById('dg-avail-line');
  if (!line) return;
  line.textContent = p ? `Available in ${p.ids.map(id => 'E-' + id).join(', ')}: ${p.avail.toLocaleString()} unit cartons${p.ids.length > 1 ? ' - oldest first' : ''}` : `Total available: ${(Number(line.dataset.total) || 0).toLocaleString()} unit cartons`;
}
async function submitGroupDelivery(groupName) {
  const cartons = ((document.getElementById('dg-cartons')||{}).value||'').trim();
  const from = dgFromPicked();
  const date    = ((document.getElementById('dg-date')||{}).value||'').trim();
  const po      = ((document.getElementById('dg-po')||{}).value||'').trim();
  const batch   = ((document.getElementById('dg-batch')||{}).value||'').trim();
  const fbr     = ((document.getElementById('dg-fbr')||{}).value||'').trim();
  const msi     = ((document.getElementById('dg-msi')||{}).value||'').trim();
  const cp      = ((document.getElementById('dg-cp')||{}).value||'').trim();
  const notes   = ((document.getElementById('dg-notes')||{}).value||'').trim();
  if (!parseFloat(cartons) || parseFloat(cartons) <= 0) { await alertDialog({ title: 'Enter cartons to deliver', kind: 'warn' }); return; }
  if (!date) { await alertDialog({ title: 'Pick a delivery date', kind: 'warn' }); return; }
  if (from && parseFloat(cartons) > from.avail) { await alertDialog({ title: `${from.ids.map(id => 'E-' + id).join(', ')} ha${from.ids.length === 1 ? 's' : 've'} only ${from.avail.toLocaleString()} cartons available`, message: 'Lower the qty, tick more jobs, or pick All jobs.', kind: 'warn' }); return; }
  // Rate / Sale Tax inputs exist only for job_btn_pricing holders; for everyone else they're simply not sent.
  const rateEl = document.getElementById('dg-rate');
  const taxEl  = document.getElementById('dg-tax');
  const body = { group_name: groupName, cartons, date, po_no: po, batch_no: batch, fbr_no: fbr, msi_no: msi, notes };
  if (from) body.job_ids = from.ids;
  if (cp !== '') body.cartons_packets = cp;
  if (rateEl || taxEl) {
    const rateStr = ((rateEl||{}).value || '').trim();
    const taxStr  = ((taxEl||{}).value  || '').trim();
    const rate = rateStr === '' ? null : parseFloat(rateStr);
    if (rate !== null && (!Number.isFinite(rate) || rate < 0)) { await alertDialog({ title: 'Rate must be a non-negative number', kind: 'warn' }); return; }
    const taxPct = parseFloat(taxStr);
    if (!Number.isFinite(taxPct) || taxPct < 0) { await alertDialog({ title: 'Sale Tax % must be a non-negative number', kind: 'warn' }); return; }
    body.rate = rate; body.tax_pct = taxPct;
  }
  showSaving(true);
  try {
    const result = await api('POST', '/api/groups/deliver', body);
    await loadJobs();
    closeModal(); render();
    const parts = (result.deliveries_made || []).map(d => `E-${d.job_id}: ${Number(d.cartons).toLocaleString()} cartons`).join(', ');
    const warn = result.unfulfilled > 0 ? ` — ${result.unfulfilled.toLocaleString()} unfulfilled (insufficient ready stock)` : '';
    notify(`Delivery recorded: ${parts}${warn}`);
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── Create Group from job (⋯ menu on a specific job) ─────────────────
// Auto-names the group after the job — same logic as the toolbar
// picker's confirmCreateGroupPicker. No name prompt; if the user
// wants a different name later they can rename via the group ⋯ menu
// (add a rename entry only if this becomes a common ask).
async function openCreateGroupModal(jobId) {
  if (!canCreateMil()) return;
  const j = jobs.find(x => x.id === jobId);
  if (!j) return;
  const baseName = String(j.name || '').trim() || `Job E-${jobId}`;
  const groupName = j.jobcode ? `${baseName} (${j.jobcode})` : baseName;
  const ok = await confirmDialog({
    title: 'Create Mil Job',
    message: `Group will be named "${groupName}" and start with E-${jobId}. More jobs can be added later.`,
    confirmText: 'Create Mil Job',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${jobId}/group`, { group_name: groupName });
    const ix = jobs.findIndex(x => x.id === jobId);
    if (ix >= 0) jobs[ix] = updated;
    render();
    notify(`Group "${groupName}" created`);
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// Toolbar Create Group — pick a job; the group is auto-named after
// that job (name + code if present, so two jobs with the same product
// name but different codes don't accidentally collide into one group).
// The group tile inherits all of the seed job's info via the shared
// tile renderer.
async function openCreateGroupPicker() {
  if (!canCreateMil()) return;
  const ungrouped = jobs
    .filter(j => j && !j.stock_group_name && !j.deleted_at)
    .sort((a, b) => b.id - a.id);
  if (!ungrouped.length) {
    await alertDialog({ title: 'No ungrouped jobs available', message: 'All existing jobs are already in a Job Group.', kind: 'info' });
    return;
  }
  // Every ungrouped job is searchable - the list used to stop at the 200
  // newest, so an older job (E-541) could not be picked at all.
  _cgpJobs = ungrouped;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:460px;">
    <h2 style="margin:0 0 4px;">Create Mil Job</h2>
    <div class="form-group">
      <label class="form-label">Seed Job *</label>
      <input type="text" id="cgp-search" placeholder="Search job no. (e.g. 541), name or company…" autocomplete="off" oninput="cgpFilter()" onkeydown="if(event.key==='Enter'){event.preventDefault();confirmCreateGroupPicker();}"
        style="width:100%;padding:8px;border-radius:6px;border:1px solid var(--border);background:var(--bg);color:var(--text);box-sizing:border-box;margin-bottom:6px;">
      <select id="cgp-job" size="8" style="width:100%;padding:4px;border-radius:6px;border:1px solid var(--border);background:var(--bg);color:var(--text);"></select>
      <div id="cgp-count" style="font-size:11px;color:var(--text2);margin-top:4px;"></div>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-mil" onclick="confirmCreateGroupPicker()">Create Mil Job</button>
    </div>
  </div>`);
  cgpFilter();
  setTimeout(() => { const el = document.getElementById('cgp-search'); if (el) el.focus(); }, 30);
}
// Create Mil Job picker list: every ungrouped job matching the search -
// "541" / "E-541" finds the job number, any other text the name / company.
// Newest first; the first match is selected so Enter / the button take it.
let _cgpJobs = [];
function cgpFilter() {
  const sel = document.getElementById('cgp-job');
  const input = document.getElementById('cgp-search');
  const count = document.getElementById('cgp-count');
  if (!sel) return;
  const raw = String((input && input.value) || '').trim().toLowerCase();
  const idNeedle = raw.replace(/^e[-\s]?/, '');
  const hits = !raw ? _cgpJobs : _cgpJobs.filter(j =>
    String(j.id) === idNeedle || String(j.id).includes(idNeedle)
    || searchMatch(`${j.name || ''} ${j.client || ''}`, raw));
  // Exact job number first, then newest first.
  const sorted = [...hits].sort((a, b) => (String(b.id) === idNeedle) - (String(a.id) === idNeedle) || b.id - a.id);
  const SHOW = 300;
  sel.innerHTML = sorted.slice(0, SHOW).map(j =>
    `<option value="${j.id}">E-${j.id} &middot; ${esc(j.name)}${j.client ? ' &middot; ' + esc(j.client) : ''}</option>`).join('');
  if (sorted.length) sel.selectedIndex = 0;
  if (count) count.textContent = !sorted.length
    ? (raw ? 'No job matches - it may already be in a MIL, or archived.' : '')
    : (sorted.length > SHOW ? `Showing ${SHOW} of ${sorted.length} - type to narrow down.` : `${sorted.length} job${sorted.length === 1 ? '' : 's'}`);
}
async function confirmCreateGroupPicker() {
  const sel = document.getElementById('cgp-job');
  const jobId = sel && sel.value ? parseInt(sel.value, 10) : null;
  if (!jobId) { notify('Pick a job to seed the group'); return; }
  const seed = jobs.find(x => x.id === jobId);
  if (!seed) { notify('Seed job not found'); return; }
  showSaving(true);
  try {
    // Server creates a stock_groups entity with client / product /
    // po_qty / jobcode / specs / template all COPIED from the seed
    // job, and links the seed job to the new group. Every job-card
    // field lives on the group's template so Edit Group can render
    // an identical form.
    const created = await api('POST', '/api/stock-groups', { seed_job_id: jobId });
    // The product's group when it had one (owner, 2026-12-24 - one MIL group per product): replaced, not added twice.
    const gi = stockGroups.findIndex(g => g && g.id === created.id);
    if (gi >= 0) stockGroups[gi] = created; else stockGroups.push(created);
    // Reload the seed job (its group_job_id + stock_group_name are
    // now set on the server) so the tile immediately reads as grouped.
    await loadJobs();
    closeModal(); notify(`Group "${created.product}" created from E-${jobId}`);
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── Add job to existing Group ─────────────────────────────────────────
async function openAddToGroupModal(jobId) {
  if (!canEditJob()) return;
  const groups = [...new Set(jobsAndOld().filter(j => j && j.stock_group_name).map(j => j.stock_group_name))].sort((a,b)=>a.localeCompare(b));
  if (!groups.length) {
    await alertDialog({ title: 'No groups exist yet', message: 'Use "Create Mil Job" on a job card to start the first group.', kind: 'info' });
    return;
  }
  const j = jobs.find(x => x.id === jobId);
  if (!j) return;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:380px;">
    <h2>Add E-${jobId} to Group</h2>
    <div style="font-size:12px;color:var(--text2);margin-bottom:12px;">${esc(j.name)}</div>
    <div class="form-group">
      <label class="form-label">Select Group</label>
      <select id="atg-select" style="width:100%;padding:8px;border-radius:6px;border:1px solid var(--border);background:var(--bg);color:var(--text);">
        ${groups.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}
      </select>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="confirmAddToGroup(${jobId})">Add to Group</button>
    </div>
  </div>`);
}
async function confirmAddToGroup(jobId) {
  const sel = document.getElementById('atg-select');
  if (!sel || !sel.value) return;
  const groupName = sel.value;
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${jobId}/group`, { group_name: groupName });
    const ix = jobs.findIndex(x => x.id === jobId);
    if (ix >= 0) jobs[ix] = updated;
    closeModal(); render();
    notify(`E-${jobId} added to group "${groupName}"`);
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// Add an existing job to a group from inside the group's modal.
async function openAddExistingToGroupModal(groupName) {
  if (!canEditJob()) return;
  const val = await promptDialog({
    title: `Add existing job to group`,
    message: `Enter a job number to add to "${groupName}" (e.g. 85 or E-85).`,
    placeholder: 'e.g. 85',
    confirmText: 'Add',
  });
  if (val === null) return;
  const m = String(val).match(/(\d+)/);
  if (!m) { notify('Enter a valid job number.'); return; }
  const targetId = parseInt(m[1], 10);
  const target = jobs.find(j => j && j.id === targetId);
  if (!target) { notify(`Job E-${targetId} not found.`); return; }
  if (target.stock_group_name && target.stock_group_name !== groupName) {
    const ok = await confirmDialog({ title: `E-${targetId} is already in group "${target.stock_group_name}" — move to "${groupName}"?`, confirmText: 'Move' });
    if (!ok) return;
  }
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${targetId}/group`, { group_name: groupName });
    const ix = jobs.findIndex(x => x.id === targetId);
    if (ix >= 0) jobs[ix] = updated;
    closeModal(); render();
    notify(`E-${targetId} added to group "${groupName}"`);
    setTimeout(() => openGroupJobsModal(groupName), 50);
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// Remove a job from its group.
async function removeJobFromGroup(jobId, groupName) {
  const ok = await confirmDialog({
    title: `Remove E-${jobId} from group "${groupName}"?`,
    message: 'The job will appear individually in the Jobs list again. Delivery history is unchanged.',
    confirmText: 'Remove',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${jobId}/group`, { group_name: null });
    const ix = jobs.findIndex(x => x.id === jobId);
    if (ix >= 0) jobs[ix] = updated;
    closeModal(); render();
    notify(`E-${jobId} removed from group`);
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── Create Next Job in Group ──────────────────────────────────────────
// Pending group to auto-assign after the new job is saved.
let _pendingGroupName = null;
// A new job of the MIL: the product's latest job card, duplicated. The server puts it in the MIL while the product's
// MIL tick is on (owner, 2026-12-24) - no forced group link from here.
function createNextJobInGroup(groupName, templateJobId) {
  if (!canDuplicateJob()) return;
  if (!templateJobId) { notify('No template job found.'); return; }
  openDuplicateJob(templateJobId);
}

// ── Client portal group tile ──────────────────────────────────────────
// Same trick as the admin group tile: render the representative job as
// a client-preview card, then swap the header id for group badges and
// the repr job's shipments block for aggregate group shipments. This
// gives us the same .job-tile.is-client-preview shape (wrapping stage
// pipeline, correct card size) as any other client tile.
function renderClientGroupTile(groupName, groupJobs, opts) {
  if (!groupJobs.length) return '';
  opts = opts || {};
  const adminControls = !!opts.adminControls;
  const stats = groupStats(groupJobs);
  const repr = groupRepresentative(groupJobs);
  const gName = jsStr(groupName);

  // Group visibility is stored independently on every member row —
  // reading any one is fine since the server keeps them in sync.
  const groupVisible = groupJobs.some(j => j.stock_group_visible === true);
  const groupToggle = adminControls
    ? `<label class="cv-toggle" style="display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:var(--text2);cursor:pointer;margin-left:auto;text-transform:uppercase;letter-spacing:0.04em;flex-shrink:0;">
         <input type="checkbox" ${groupVisible ? 'checked' : ''} onclick="event.stopPropagation()" onchange="toggleGroupClientVisible(${gName}, this.checked)" style="width:16px;height:16px;accent-color:#166534;cursor:pointer;">
         Show to client
       </label>`
    : '';

  const groupBadge = `<span class="badge" style="background:#7c3aed;color:#fff;font-weight:700;" title="${esc(groupName)}">GROUP</span>`;
  // Real client only counts individually-visible jobs; admin sees the full count.
  const viewCount = adminControls ? groupJobs.length : groupJobs.filter(j => j.client_visible !== false).length;
  const viewJobsBtn = viewCount > 0
    ? `<button class="btn btn-sm" onclick="openClientGroupJobsModal(${gName})" title="See every job in this group">View Jobs (${viewCount})</button>`
    : '';
  const statChips = groupStatChipsHtml(stats);

  // Aggregate shipments across every member — replaces clientDeliveriesBreakdown
  // for the repr job, which would otherwise show only that job's own history.
  const totalBooked = groupJobs.reduce((s, j) => s + (parseFloat(String(j.qty||'').replace(/[^0-9.]/g,''))||0), 0);
  const allDeliveries = [];
  for (const j of groupJobs) {
    for (const d of (Array.isArray(j.deliveries) ? j.deliveries : [])) {
      if (d) allDeliveries.push(d);
    }
  }
  const sortedShips = [...allDeliveries].sort((a, b) => (b.date > a.date ? 1 : -1));
  const VISIBLE = 3;
  const renderShipRow = d => {
    const ct = d.cartons ? Number(String(d.cartons).replace(/[^0-9.]/g,'')).toLocaleString() + ' cartons' : '';
    const dt = d.date ? esc(fmtDMY(d.date) || d.date) : '';
    const refBits = [d.po_no && ('PO ' + esc(d.po_no)), d.batch_no && ('Batch ' + esc(d.batch_no))].filter(Boolean).join(' · ');
    return `<div style="padding:2px 0;"><div style="display:flex;justify-content:space-between;gap:8px;"><span style="color:var(--text2);">${dt}${refBits ? ' <span style="color:var(--text3);">· ' + refBits + '</span>' : ''}</span><span style="font-weight:600;">${ct}</span></div></div>`;
  };
  const visRows = sortedShips.slice(0, VISIBLE).map(renderShipRow).join('');
  const hidRows = sortedShips.slice(VISIBLE).map(renderShipRow).join('');
  const moreId = `cg-more-${String(groupName).replace(/[^a-z0-9]/gi,'_')}`;
  const groupShipHtml = sortedShips.length ? `<div style="margin-top:6px;padding:8px 10px;background:#dcfce7;border:1px solid #22c55e;border-radius:8px;font-size:12px;">
    <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.4px;color:#9a3412;font-weight:700;margin-bottom:4px;">Shipments (all jobs in group)</div>
    ${visRows}
    ${hidRows ? `<div id="${esc(moreId)}" style="display:none;">${hidRows}</div><div style="text-align:center;margin-top:4px;"><button type="button" onclick="const m=document.getElementById('${esc(moreId)}');const b=this;const open=m.style.display!=='none';m.style.display=open?'none':'block';b.textContent=open?'Show all shipments (${sortedShips.length})':'Show fewer';" style="background:none;border:none;color:#9a3412;font-size:11px;font-weight:700;text-decoration:underline;cursor:pointer;padding:2px;">Show all shipments (${sortedShips.length})</button></div>` : ''}
    <div style="display:flex;justify-content:space-between;gap:8px;padding-top:4px;margin-top:4px;border-top:1px solid #e5e7eb;font-weight:700;"><span>Total shipped</span><span>${stats.delivered.toLocaleString()}${totalBooked ? ' / ' + totalBooked.toLocaleString() + ' cartons' : ' cartons'}</span></div>
  </div>` : '';

  // Build the display source. The tile must read as the GROUP's own
  // identity (product / client / code / PO Qty / specs / coatings),
  // NOT as the seed sub job's — that was the source of the "old
  // values everywhere" complaint. Runtime state (stage_index / stages
  // / log / deliveries / issuance_status / inventory_item_id) stays
  // pulled from the representative sub job so the stage ribbon,
  // machine SVG, and deliveries block continue to animate and
  // aggregate correctly.
  const groupIdForTileSource = (groupJobs.find(j => j && j.group_job_id) || {}).group_job_id || null;
  const groupEntForSource = groupIdForTileSource ? stockGroupById(groupIdForTileSource) : null;
  const tpl = (groupEntForSource && groupEntForSource.template && typeof groupEntForSource.template === 'object') ? groupEntForSource.template : {};
  const newest = groupJobs.reduce((a, b) => (b.id > a.id ? b : a), groupJobs[0]);
  const displaySource = groupEntForSource ? {
    ...repr,
    name:    (groupEntForSource.product || tpl.name || repr.name),
    client:  (groupEntForSource.client || tpl.client || repr.client),
    jobcode: (groupEntForSource.jobcode || tpl.jobcode || repr.jobcode || ''),
    qty:     (groupEntForSource.po_qty || ''),   // MIL Qty
    // The details of its newest job card (owner, 2026-12-24 - no job card on the group).
    size:    (newest.size || repr.size || ''),
    paper:   (newest.paper || repr.paper || ''),
    coatings: Array.isArray(newest.coatings) ? newest.coatings : (Array.isArray(repr.coatings) ? repr.coatings : []),
    // PO No. + Batch No. vary per sub job — blank at the group level
    // so the tile doesn't misleadingly show one sub's ref / bno.
    ref: '',
    bno: '',
    // Group has its own client_visible; independent of any sub's flag.
    client_visible: !!groupEntForSource.client_visible,
  } : repr;

  // Render from the displaySource (group entity when available, else
  // the sub job for legacy groups without an entity).
  let html = renderJobCard(displaySource, { clientPreview: true, isGroupTile: true });

  // 1. Replace the E-{id} + any surrounding clientTopRow with our group header.
  const groupTopRow = `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
    <span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">${groupBadge}${viewJobsBtn}</span>
    ${groupToggle}
  </div>`;
  // The clientTopRow is either a flex row with E-{id} or a simple div with E-{id}.
  // Replace whichever form it takes.
  if (html.includes('display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;')) {
    html = html.replace(/<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">[\s\S]*?<\/div>\s*<\/div>/, groupTopRow);
  } else {
    html = html.replace(/<div style="margin-bottom:4px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">[\s\S]*?<\/div>/, groupTopRow);
  }

  // 2. Replace the repr job's stage badge with group stat chips.
  html = html.replace(/<div class="tile-head">[\s\S]*?<\/div>/, `<div class="tile-head">${statChips}</div>`);
  // (PO Qty override is no longer done via regex — displaySource
  // already carries the group's own po_qty via .qty, so
  // renderJobCard emitted the right value the first time.)

  // 3. Replace the repr job's shipments block with the aggregate one.
  //    clientDeliveriesBreakdown emits a distinctive outer div; if it
  //    ran, cut from its start to just before the tile-closing </div>
  //    (in clientPreview, the shipments block is the last thing in the
  //    tile). Otherwise, insert the aggregate block just before the
  //    tile close.
  const shipStart = html.indexOf('<div style="margin-top:6px;padding:8px 10px;background:#dcfce7');
  const lastClose = html.lastIndexOf('</div>');
  if (shipStart !== -1 && shipStart < lastClose) {
    html = html.slice(0, shipStart) + groupShipHtml + '\n  </div>';
  } else if (groupShipHtml) {
    html = html.slice(0, lastClose) + groupShipHtml + '\n  </div>';
  }

  // 4. Slim the facts row on the group tile down to the three fields the
  //    owner wants at aggregate level: PO Qty, Coatings, Code. Everything
  //    else (PO No., Batch No., Ready Qty, Job Date, Deadline) still shows
  //    on each individual member inside the View Jobs modal, where the
  //    normal client-preview facts row runs untouched.
  // Read from displaySource, NOT repr — the group's OWN po_qty /
  // coatings / jobcode must win, otherwise this row silently overrides
  // step 3's group-entity values with the seed sub job's values.
  const coatingsStr = Array.isArray(displaySource.coatings) ? displaySource.coatings.filter(Boolean).join(', ') : '';
  const groupFactsHtml = [
    displaySource.qty     ? `<span><b>Mil Qty</b> ${esc(displaySource.qty)}</span>` : '',
    coatingsStr           ? `<span><b>Coatings</b> ${esc(coatingsStr)}</span>` : '',
    displaySource.jobcode ? `<span><b>Code</b> ${esc(displaySource.jobcode)}</span>` : '',
  ].filter(Boolean).join('');
  html = html.replace(
    /<div class="tile-facts">[\s\S]*?<\/div>/,
    groupFactsHtml ? `<div class="tile-facts">${groupFactsHtml}</div>` : ''
  );

  // 5. Purple top-border marker for the group.
  html = html.replace('class="job-tile ', 'class="job-tile group-card ');

  return html;
}

// Client-side "View Jobs" — read-only modal showing every member job as
// a clientPreview job card (no admin controls). Uses the SAME renderer
// the client portal already uses so the visual is 1:1.
function openClientGroupJobsModal(groupName) {
  // Admin's Client View preview uses clientViewJobs; the real client
  // portal uses clientJobs (populated by GET /api/client/jobs).
  const adminSrc = (typeof clientViewJobs !== 'undefined' && Array.isArray(clientViewJobs) && clientViewJobs.length)
    ? clientViewJobs : null;
  const clientSrc = (typeof clientJobs !== 'undefined' && Array.isArray(clientJobs) && clientJobs.length)
    ? clientJobs : null;
  const src = adminSrc || clientSrc || [];
  const isAdmin = !!adminSrc;
  const allGroupJobs = src.filter(j => j && j.stock_group_name === groupName).sort((a, b) => b.id - a.id);
  if (!allGroupJobs.length) { notify('No jobs found for this group'); return; }
  // Real client only sees individually-visible jobs in this modal; admin
  // preview sees all so they can flip toggles for each one.
  const groupJobs = isAdmin ? allGroupJobs : allGroupJobs.filter(j => j.client_visible !== false);
  if (!groupJobs.length) { notify('No individually-visible jobs in this group'); return; }
  const tiles = groupJobs.map(j => `<div style="margin-bottom:12px;">${renderJobCard(j, { clientPreview: true, adminControls: isAdmin })}</div>`).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:1100px;max-height:calc(100vh - 40px);max-height:calc(100dvh - 40px);display:flex;flex-direction:column;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px;flex:0 0 auto;">
      <div>
        <h2 style="margin:0 0 4px;">${esc(groupName)}</h2>
        <div style="font-size:12px;color:var(--text2);">${groupJobs.length} job${groupJobs.length===1?'':'s'} in this group</div>
      </div>
      <button class="btn btn-sm" onclick="closeModal()">Close</button>
    </div>
    <div class="jobs-list--cards" style="flex:1 1 auto;overflow-y:auto;padding-right:6px;">${tiles}</div>
  </div>`);
}

// Size / GSM is filled in FROM the paper (hidden on the form). A job saved
// with no paper item saves no size - otherwise a removed paper's "20x30"
// lingers on the print, the Station and the Sale Report (owner, 2026-10-05).
// An old job that names its paper the pre-inventory way keeps its typed size.
function jobFormSizeToSave(inventoryItemId) {
  const typed = ((document.getElementById('f-size') || {}).value || '').trim();
  if (inventoryItemId) return typed;
  const edId = parseInt((document.getElementById('f-editing-id') || {}).value, 10);
  const prior = Number.isFinite(edId) ? jobs.find(x => x.id === edId) : null;
  const pt = prior && prior.particulars && prior.particulars.paper_types;
  return (Array.isArray(pt) && pt.some(Boolean)) ? typed : '';
}
function getFormData() {
  const itemEl = document.getElementById('f-inventory-item');
  const inventory_item_id = itemEl && itemEl.value ? parseInt(itemEl.value, 10) : null;
  // Cut workflow: cut_size = dimensions from "Cutting Size / GSM"; offcut_size
  // is computed as (source - cut). Both null if toggle is off OR we can't
  // resolve a valid offcut from the source — that way the server's "no cut"
  // path runs cleanly instead of recording half-set state.
  const cutToggle  = (document.getElementById('f-cut-toggle')||{}).checked;
  const cutSizeRaw = dimsOnly(normalizeCuttingSize((document.getElementById('f-cutting-size')||{}).value));
  const sourceItem = inventory_item_id ? inventoryAll.find(i => i.id === inventory_item_id) : null;
  const computedOffcut = (cutToggle && sourceItem && cutSizeRaw)
    ? computeOffcutSize(sourceItem.size, cutSizeRaw)
    : null;
  const sendCut = !!(cutToggle && cutSizeRaw && computedOffcut);
  return {
    name: document.getElementById('f-name').value.trim(),
    client: document.getElementById('f-client').value.trim(),
    jobcode: document.getElementById('f-jobcode').value.trim(),
    ref: document.getElementById('f-ref').value.trim(),
    dateissued: document.getElementById('f-dateissued').value,
    deadline: document.getElementById('f-deadline').value,
    size: jobFormSizeToSave(inventory_item_id),
    ups: document.getElementById('f-ups').value.trim(),
    sheets: jobSecondPaperActive() ? String(jobFormTotalSheets()) : document.getElementById('f-sheets').value.trim(),
    qty: document.getElementById('f-qty').value.trim(),
    machine: document.getElementById('f-machine').value,
    coatings: [...document.querySelectorAll('input[name="f-coatings"]:checked')].map(c=>c.value),
    priority: document.getElementById('f-priority').value,
    // delqty is the legacy pre-ledger "delivered qty" scalar — jobs.js's
    // partial-delivery logic (isPartialDelivery, the DELIVERED/READY/IN
    // PROCESS tile badges, Finalize as Delivered) falls back to it as
    // "already shipped" whenever the real deliveries[] ledger is empty.
    // This used to read the Ready to Delivery Qty input, which is a
    // completely different thing (finished/staged production output,
    // NOT a customer shipment) — saving that field on any in-flight job
    // silently marked it as partially delivered with zero real
    // deliveries recorded. saveEdit()/saveAdd() set the real value
    // (preserve for edits, blank for new jobs); leave it out of the
    // normal DOM-collection path entirely so it can't get re-polluted.
    delqty: undefined,
    cartonqty: document.getElementById('f-cartonqty').value.trim(),
    notes: document.getElementById('f-notes').value.trim(),
    bno: document.getElementById('f-bno').value.trim(),
    mfgdate: document.getElementById('f-mfgdate').value,
    expdate: document.getElementById('f-expdate').value,
    mrp: document.getElementById('f-mrp').value.trim(),
    particulars: collectParticulars(),
    inventory_item_id,
    cut_size:    sendCut ? cutSizeRaw     : null,
    offcut_size: sendCut ? computedOffcut : null,
    is_shade_card: !!(document.getElementById('f-is-shade-card') || {}).checked,
    // Job type (owner, 2026-12-03) - only when the card has the box (a group's card has none).
    job_type: jobTypeTicksOnCard() ? jobTypeFromForm() : undefined,
    client_visible: !!(document.getElementById('f-client-visible') || {}).checked,
    // Group link — populated by duplicateGroupIntoJob when opening the
    // duplicate modal from a group tile. Server attaches the new sub
    // job to that group + stamps stock_group_name from group.product.
    group_job_id: (() => {
      const el = document.getElementById('f-group-job-id');
      const v = el ? parseInt(el.value, 10) : NaN;
      return Number.isFinite(v) && v > 0 ? v : null;
    })(),
  };
}

function collectParticulars() {
  const out = {};
  // Prior particulars for the job currently being edited — needed so an
  // admin Save merges (rather than overwrites) each row. Without this
  // the station-written entries[] (per-day per-machine sheet counts +
  // waste stamps), coatings_done round-trip fields, and every non-
  // display sub-field got silently wiped on every job-card Save,
  // because the row payload below only carries {details, quantity,
  // name, signature}. That's why deleted entries appeared to "come
  // back" and why the reports drifted after an unrelated edit.
  const editingIdCP = (() => {
    const el = document.getElementById('f-editing-id');
    return el ? parseInt(el.value, 10) : null;
  })();
  const priorParticularsCP = editingIdCP
    ? ((jobs.find(x => x.id === editingIdCP) || {}).particulars || {})
    : {};
  // The coating rows as they were drawn (a coating just ticked has no row until the redraw), else the live ticks.
  const liveCoatingsCP = [...document.querySelectorAll('input[name="f-coatings"]:checked')].map(c => c.value);
  const coatForm = jcCoatForm && (parseInt(jcCoatForm.job.id, 10) || 0) === (editingIdCP || 0) ? jcCoatForm : { job: { coatings: liveCoatingsCP, particulars: priorParticularsCP } };
  const coatRows = {};
  particularsRowsFor(coatForm.job).forEach(r => {
    if (r.type) return;
    if (COAT_ROW_INFO[r.key]) {   // put together per section below
      const was = {}, now = {};
      ['details', 'quantity', 'name', 'signature'].forEach(sub => {
        const el = document.getElementById(`p-${r.key}-${sub}`);
        now[sub] = el ? el.value.trim() : ''; was[sub] = el ? String(el.dataset.was || '').trim() : '';
      });
      coatRows[r.key] = { was, now: Object.values(now).some(Boolean) ? now : null };
      return;
    }
    // CTP-setup fields (artworks_matter_approval / shade_card / plates /
    // no_of_colors) don't have p-<key>-details inputs anymore — they live
    // in the compact Row-7 mirror above and are collected below.
    if (CTP_PARTICULARS_KEYS.has(r.key)) return;
    const cell = sub => (document.getElementById(`p-${r.key}-${sub}`)||{}).value || '';
    const priorRow = (priorParticularsCP[r.key] && typeof priorParticularsCP[r.key] === 'object')
      ? priorParticularsCP[r.key] : {};
    const rowPatch = { details: jcSavedCell(r.key, 'details', cell('details').trim(), priorRow), quantity: jcSavedCell(r.key, 'quantity', cell('quantity').trim(), priorRow), name: jcSavedCell(r.key, 'name', cell('name').trim(), priorRow), signature: jcSavedCell(r.key, 'signature', cell('signature').trim(), priorRow) };
    // Admin-blanked ALL 4 display cells is the explicit "delete this
    // row" gesture — don't send the key. Server PUT then detects the
    // key is gone from particulars vs prior, drops entries[], and
    // purges the log+badge remnants so the row (and its report rows)
    // clear cleanly.
    // Any single filled cell means "keep the row" — merged with prior
    // so entries[] and coatings_done round-trip fields survive the
    // admin's edit.
    const anyInput = rowPatch.details || rowPatch.quantity || rowPatch.name || rowPatch.signature;
    if (anyInput) {
      out[r.key] = { ...priorRow, ...rowPatch };
    }
  });
  // The coatings: 2+ in a section are saved together on the section's own rows, each entry marked with its coating;
  // one alone marks its entries too, so they stay its own when another coating is added later.
  COAT_SECTIONS.forEach(sec => {
    const fins = coatSectionFinishes(coatForm.job, sec);
    [sec.sheets, sec.waste].forEach(base => {
      if (fins.length > 1) {
        const row = coatMergeRow(coatForm.job, base, fins, sec, coatRows, priorParticularsCP[base], coatForm.edited);
        if (row) out[base] = row;
      } else if (fins.length && out[base]) {
        const list = coatEntriesOf(out[base]);
        out[base] = list.length ? { ...out[base], entries: list.map(e => (e && !e.finish ? { ...e, finish: fins[0] } : e)) } : { ...out[base], finish: fins[0] };
      }
    });
  });
  // Carton Shipper + Loose Carton Shipper rows (their own rows under Ready
  // to Delivery Qty): same keep / merge / blank-to-delete rules as above.
  for (const sk of ['ready_packets_qty', 'loose_shipper_qty']) {
    if (!document.getElementById(`p-${sk}-quantity`)) continue;
    const cell = sub => (document.getElementById(`p-${sk}-${sub}`)||{}).value || '';
    const priorRow = (priorParticularsCP[sk] && typeof priorParticularsCP[sk] === 'object') ? priorParticularsCP[sk] : {};
    const rowPatch = { details: jcSavedCell(sk, 'details', cell('details').trim(), priorRow), quantity: cell('quantity').trim(), name: cell('name').trim(), signature: cell('signature').trim() };
    if (rowPatch.details || rowPatch.quantity || rowPatch.name || rowPatch.signature) out[sk] = { ...priorRow, ...rowPatch };
  }
  // Row-7 (CTP setup) — writes back onto the same particulars keys so
  // reports + the print card stay compatible with legacy data. Prior
  // state is merged so the Station-stamped .name (and any entries[]) is
  // never wiped by a modal save; only the fields we own change.
  //   Artworks / Shade Card → .quantity = 'Yes' | ''   (checkbox)
  //   Plates / No. of Colors → .quantity = "<n>"       (text)
  //   Name                   → never written from modal — set by Station
  const editingIdEl0 = document.getElementById('f-editing-id');
  const editingId0   = editingIdEl0 ? parseInt(editingIdEl0.value, 10) : null;
  const priorParticulars = editingId0 ? ((jobs.find(x => x.id === editingId0) || {}).particulars || {}) : {};
  const mergeField = (key, patch) => {
    const prev = (priorParticulars[key] && typeof priorParticulars[key] === 'object') ? priorParticulars[key] : {};
    return { ...prev, ...patch };
  };
  const ammaOn    = !!(document.getElementById('p-ctp-amma')  ||{}).checked;
  const scOn      = !!(document.getElementById('p-ctp-shade') ||{}).checked;
  const leafletOn = !!(document.getElementById('p-ctp-leaflet')||{}).checked;
  const noScOn    = !!(document.getElementById('p-ctp-noshade')||{}).checked;
  const eLeafOn   = !!(document.getElementById('p-ctp-eleaflet')||{}).checked;
  const platesQty = (document.getElementById('p-ctp-plates')||{}).value?.trim() || '';
  const colorsQty = (document.getElementById('p-ctp-colors')||{}).value?.trim() || '';
  const ammaMerged   = mergeField('artworks_matter_approval', { quantity: ammaOn ? 'Yes' : '' });
  const shadeMerged  = mergeField('shade_card',               { quantity: scOn   ? 'Yes' : '' });
  const leafletMerged = mergeField('inside_leaflet',          { quantity: leafletOn ? 'Yes' : '' });
  const noScMerged   = mergeField('no_shade_card',            { quantity: noScOn ? 'Yes' : '' });
  const eLeafMerged  = mergeField('e_leaflet',                { quantity: eLeafOn ? 'Yes' : '' });
  const platesMerged = mergeField('plates',                   { quantity: platesQty });
  const colorsMerged = mergeField('no_of_colors',             { quantity: colorsQty });
  if (Object.values(ammaMerged  ).some(v => v !== '' && v != null)) out.artworks_matter_approval = ammaMerged;
  if (Object.values(shadeMerged ).some(v => v !== '' && v != null)) out.shade_card               = shadeMerged;
  if (Object.values(leafletMerged).some(v => v !== '' && v != null)) out.inside_leaflet          = leafletMerged;
  if (Object.values(noScMerged  ).some(v => v !== '' && v != null)) out.no_shade_card            = noScMerged;
  if (Object.values(eLeafMerged ).some(v => v !== '' && v != null)) out.e_leaflet                = eLeafMerged;
  if (Object.values(platesMerged).some(v => v !== '' && v != null)) out.plates                   = platesMerged;
  if (Object.values(colorsMerged).some(v => v !== '' && v != null)) out.no_of_colors             = colorsMerged;
  out.cutting_size_gsm = normalizeCuttingSize((document.getElementById('f-cutting-size')||{}).value) || '';
  // quantity_of_packets is the TOTAL. When a 2nd paper split is active the
  // f-packets box holds only the PRIMARY, so recombine primary + secondary;
  // otherwise f-packets already holds the full total.
  out.quantity_of_packets = jobSecondPaperActive()
    ? String(jobFormTotalPackets())
    : ((document.getElementById('f-packets')||{}).value?.trim() || '');
  out.sheet_cut = (document.getElementById('f-sheet-cut')||{}).value || '1/1';
  out.comments = (document.getElementById('p-comments')||{}).value?.trim() || '';
  // Secondary paper block — set only when the checkbox is on AND a
  // valid 2nd paper is picked AND packets > 0. Otherwise we clear the
  // key so a job that had one but the PM turned it off doesn't keep
  // ghost state. Server autoConsumeOffcut reads this on CTP forward.
  const useSecond = !!(document.getElementById('f-use-second-paper')||{}).checked;
  const secondId  = parseInt((document.getElementById('f-inventory-item-2')||{}).value, 10);
  const secondPkts = parseFloat((document.getElementById('f-packets-2')||{}).value);
  if (useSecond && Number.isFinite(secondId) && Number.isFinite(secondPkts) && secondPkts > 0) {
    // Preserve issued_sheets from the prior secondary_paper when the paper
    // source hasn't changed — this block used to be rebuilt from scratch on
    // every Save, silently wiping the "already issued" tracking and making
    // an already-issued 2nd paper reappear as a pending issue request the
    // next time anyone edited an unrelated field on the job card. Switching
    // to a genuinely different paper item correctly resets it to fresh.
    const priorSec = priorParticularsCP.secondary_paper;
    const sameSecondaryItem = priorSec && samePaperForIssue(priorSec.inventory_item_id, secondId);
    const secondCut = ((document.getElementById('f-sheet-cut-2')||{}).value || '1/1');
    out.secondary_paper = {
      inventory_item_id: secondId,
      packets: secondPkts,
      sheet_cut: secondCut,
      ...extraPaperCut('-2', secondId),
      offcut_from: oqFromRead('-2'),
      ...(sameSecondaryItem && priorSec.issued_sheets != null ? { issued_sheets: priorSec.issued_sheets } : {}),
    };
  } else {
    // Explicit null so the merge in the row-preservation code path doesn't
    // silently keep an old secondary. (undefined would inherit from prior.)
    out.secondary_paper = null;
  }
  out.offcut_from = oqFromRead('');
  // 3rd paper - the same rules, and only beside a 2nd paper.
  const useThird  = useSecond && !!(document.getElementById('f-use-third-paper')||{}).checked;
  const thirdId   = parseInt((document.getElementById('f-inventory-item-3')||{}).value, 10);
  const thirdPkts = parseFloat((document.getElementById('f-packets-3')||{}).value);
  if (out.secondary_paper && useThird && Number.isFinite(thirdId) && Number.isFinite(thirdPkts) && thirdPkts > 0) {
    const priorThird = priorParticularsCP.third_paper;
    const sameThirdItem = priorThird && samePaperForIssue(priorThird.inventory_item_id, thirdId);
    out.third_paper = {
      inventory_item_id: thirdId,
      packets: thirdPkts,
      sheet_cut: ((document.getElementById('f-sheet-cut-3')||{}).value || '1/1'),
      ...extraPaperCut('-3', thirdId),
      offcut_from: oqFromRead('-3'),
      ...(sameThirdItem && priorThird.issued_sheets != null ? { issued_sheets: priorThird.issued_sheets } : {}),
    };
  } else {
    out.third_paper = null;
  }
  // Special-colors block — read from the DOM editor rendered by
  // renderSpecials(). Drop entirely-empty entries so a job never carries
  // a `[{name:"", mix:[]}]` ghost. Capped at MAX_SPECIALS to defend
  // against future UI changes; renderSpecials also enforces the cap.
  const specials = (typeof readSpecialsFromDOM === 'function' ? readSpecialsFromDOM() : [])
    .map(s => ({
      name: (s.name || '').toLowerCase(),
      mix:  (s.mix || [])
        .map(m => ({ color: (m.color||'').toLowerCase(), pct: (m.pct||'').trim() }))
        .filter(m => m.color || m.pct),
    }))
    .filter(s => s.name || s.mix.length)
    .slice(0, 5);
  if (specials.length) out.special_colors = specials;
  // Preserve the packets top-up ledger through save. Top-ups aren't editable
  // from the form; they're managed via the Pending Stock queue. Losing them
  // here would silently wipe pending/approved history on every job edit.
  const editingIdEl = document.getElementById('f-editing-id');
  const editingId = editingIdEl ? parseInt(editingIdEl.value, 10) : null;
  if (editingId) {
    const prior = jobs.find(x => x.id === editingId);
    const priorP = (prior && prior.particulars) || {};
    if (Array.isArray(priorP.packets_topups) && priorP.packets_topups.length) out.packets_topups = priorP.packets_topups;
    // Partial-issuance marker lives outside the form fields — preserve it
    // so an unrelated Edit doesn't wipe the store keeper's partial issue.
    if (priorP.partial_pending_sheets) out.partial_pending_sheets = priorP.partial_pending_sheets;
    // ready_packets_qty is written by the Ready-to-Deliver station. A job
    // card without its Carton Shipper row on screen (none of this form's
    // rows reach it) keeps the prior value instead of wiping it on save.
    if (!document.getElementById('p-ready_packets_qty-quantity') && !out.ready_packets_qty && priorP.ready_packets_qty) out.ready_packets_qty = priorP.ready_packets_qty;
    if (!document.getElementById('p-loose_shipper_qty-quantity') && !out.loose_shipper_qty && priorP.loose_shipper_qty) out.loose_shipper_qty = priorP.loose_shipper_qty;
    // offcut_pre_consumed is written by the server on CTP forward and
    // read on Issue Stock. NOT surfaced in this form. Preserve so an
    // admin edit after CTP doesn't wipe the record — losing it would
    // make the store keeper's popup show the full need instead of the
    // reduced fresh need, and drop the offcut consumption trace.
    if (priorP.offcut_pre_consumed) out.offcut_pre_consumed = priorP.offcut_pre_consumed;
    // Same story for over_issue_pending / over_issue_decisions — set by
    // the extra-issuance workflow. Not touched by the form.
    if (priorP.over_issue_pending)   out.over_issue_pending   = priorP.over_issue_pending;
    if (priorP.over_issue_decisions) out.over_issue_decisions = priorP.over_issue_decisions;
    // "Processed without paper" stamp (Admin) - not a form field either.
    // Dropping it would silently put the job back to needing paper.
    if (priorP.paper_waived) out.paper_waived = priorP.paper_waived;
  }
  return out;
}

// Live "Available: X packets · Need: Y packets" hint next to the paper picker.
// Uses packets (not sheets) so it stays clear when a cut is applied — e.g.
// 2,800 working sheets at 1/4 cut = 700 raw sheets = 7 packets from stock.
// Offcut available (owner, 2026-11-17): offcut in stock of the same paper type, the size either way round (16x20 =
// 20x16) and gsm within 50 - next to the paper (its sheet size) and the cutting size. Tap it for the list.
function offcutSizeKey(sz) {
  const m = String(sz || '').toLowerCase().replace(/\s+/g, '').match(/^(\d+(?:\.\d+)?)[x×*](\d+(?:\.\d+)?)/);
  return m ? [+m[1], +m[2]].sort((a, b) => a - b).join('x') : '';
}
// Offcut in the store now (owner, 2026-12-12): Patti, an offcut paper (Add Paper Item's Offcut tick / the Offcut
// queue) or paper still tagged OFFCUT - all of it is recommended for a size it fits.
// The store's offcut now (owner, 2026-12-12): an offcut paper item, paper tagged OFFCUT from the Offcut queue, or an
// old offcut item that came off a job - not Patti, which has its own report.
function isStoreOffcut(i) { return !!(i && (i.offcut_paper || i.offcut_tagged || (i.is_offcut && !isPattiItem(i)))); }
function isOffcutLike(it) { return !!(it && (it.is_offcut || it.offcut_paper || it.offcut_tagged)); }
// A picker group that is offcut of one of the wanted sizes (either way round), of the primary's paper and gsm when
// one is given - shown first and shaded in the paper pickers.
function offcutGroupFits(items, wanted, primary) {
  const keys = [...(wanted || [])].map(offcutSizeKey).filter(Boolean);
  if (!keys.length || !items.some(isOffcutLike)) return false;
  const rep = items[0];
  if (primary && !((rep.paper_type || '') === (primary.paper_type || '') && String(rep.gsm || '') === String(primary.gsm || ''))) return false;
  return items.some(i => isOffcutLike(i) && keys.includes(offcutSizeKey(i.size)));
}
function offcutMatches(type, size, gsm) {
  const want = offcutSizeKey(size), t = String(type || '').trim().toLowerCase(), g = parseFloat(gsm);
  if (!want || !t) return [];
  return (inventoryAll || []).filter(i => i && isOffcutLike(i) && !i.deleted_at && (+i.current_balance || 0) > 0
    && String(i.paper_type || '').trim().toLowerCase() === t && offcutSizeKey(i.size) === want
    && (!Number.isFinite(g) || !(parseFloat(i.gsm) > 0) || Math.abs(parseFloat(i.gsm) - g) <= 50));
}
function offcutAvailHtml(list, slot) {
  if (!list.length) return '';
  const pk = list.reduce((a, i) => { const k = isReamPaper(i.paper_type) ? 'reams' : 'pkts'; a[k] += (+i.current_balance || 0) / packetSize(i.paper_type); return a; }, { pkts: 0, reams: 0 });
  const tot = [pk.pkts ? +pk.pkts.toFixed(2) + ' pkts' : '', pk.reams ? +pk.reams.toFixed(2) + ' reams' : ''].filter(Boolean).join(' + ');
  const rows = list.map(i => `<div><b style="font-size:10px;color:${isPattiItem(i) ? '#92400e' : '#155e75'};">${isPattiItem(i) ? 'PATTI' : 'OFFCUT'}</b> ${esc([i.paper_type, i.size, i.gsm ? i.gsm + 'gsm' : ''].filter(Boolean).join(' '))}${i.brand ? ' · ' + esc(i.brand) : ''} - <b>${+((+i.current_balance || 0) / packetSize(i.paper_type)).toFixed(2)} ${isReamPaper(i.paper_type) ? 'reams' : 'pkts'}</b></div>`).join('');
  // Patti only (owner, 2026-12-14): orange like the Patti buttons; offcut stays blue.
  return `<span class="offcut-avail${list.every(isPattiItem) ? ' patti' : ''}" onclick="event.stopPropagation(); const d = document.getElementById('offcut-avail-list-${slot}'); if (d) d.style.display = d.style.display === 'none' ? 'block' : 'none';" title="Offcut / Patti of this size is in stock - tap for the list">&#9432; ${list.every(isPattiItem) ? 'Patti' : list.some(isPattiItem) ? 'Offcut / Patti' : 'Offcut'} available · ${tot}</span>
    <div class="offcut-avail-list" id="offcut-avail-list-${slot}" style="display:none;">${rows}</div>`;
}
function updateOffcutAvail() {
  const pEl = document.getElementById('offcut-avail-paper'), cEl = document.getElementById('offcut-avail-cut');
  if (!pEl && !cEl) return;
  const hidden = document.getElementById('f-inventory-item');
  const it = hidden && hidden.value ? inventoryAll.find(x => x.id === parseInt(hidden.value, 10)) : null;
  // The paper: its own sheet size (only when it is fresh paper - an offcut paper is offcut already).
  if (pEl) pEl.innerHTML = it && !isOffcutLike(it) ? offcutAvailHtml(offcutMatches(it.paper_type, it.size, it.gsm), 'paper') : '';
  // The cutting size ("21x17" or "21x17 / 270"): the paper's type, the gsm typed there or the paper's.
  if (cEl) {
    const raw = String((document.getElementById('f-cutting-size') || {}).value || '');
    const g = (raw.split('/')[1] || '').trim();
    const sameAsPaper = it && offcutSizeKey(raw) === offcutSizeKey(it.size);
    cEl.innerHTML = it && !sameAsPaper ? offcutAvailHtml(offcutMatches(it.paper_type, raw, g || it.gsm), 'cut') : '';
  }
}
function updateStockHint() {
  updateOffcutAvail();
  const hidden = document.getElementById('f-inventory-item');
  const hint = document.getElementById('stock-hint');
  if (!hidden || !hint) return;
  if (!hidden.value) { hint.textContent = ''; hint.className = 'stock-hint'; return; }
  const itemId = parseInt(hidden.value, 10);
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  const balance = parseInt(hidden.dataset.balance, 10) || 0;
  const sheetsNeed = parseInt((document.getElementById('f-sheets')||{}).value, 10) || 0;
  const cutStr = (document.getElementById('f-sheet-cut')||{}).value || '1/1';
  const cutPieces = parseInt(cutStr.split('/')[1], 10) || 1;
  const ps   = it ? packetSize(it.paper_type)      : 100;
  const unit = it ? packetUnitLabel(it.paper_type) : 'Packets';
  // 2dp fractional formatter — matches the split-issuance popup so a
  // job that legitimately needs 0.73 reams shows as 0.73, not the old
  // Math.ceil result of "Need: 1 Ream" which looked like an extra ream
  // was being asked for. Store keeper can pull a partial packet via
  // the split-issuance popup (see commits 97bc09b, 4bd218d).
  const fracPkts = n => Number.isInteger(n) ? n : +(+n).toFixed(2);
  const availPkts  = fracPkts(balance / ps);
  const rawNeed    = sheetsNeed / cutPieces;
  const neededPktsGross = sheetsNeed > 0 ? (rawNeed / ps) : 0;
  // f-sheets already holds the PRIMARY-only sheets when a 2nd paper split
  // is active (the secondary lives in f-sheets-2), so neededPktsGross is
  // already the primary need — no separate secondary subtraction here
  // (doing so would double-subtract). When there's no 2nd paper, f-sheets
  // is the full total and this is just the plain need.
  const neededPkts = fracPkts(Math.max(0, neededPktsGross));
  // Other pending jobs on the same paper group.
  const editingId = parseInt((document.getElementById('f-editing-id') || {}).value, 10) || 0;
  const key = it ? paperGroupKey(it) : null;
  let otherPendingSheets = 0;
  if (key) {
    (jobs || []).forEach(j => {
      if (j.id === editingId) return;
      if (!j.inventory_item_id) return;
      if (j.issuance_status === 'issued' && !isPartialIssuance(j)) return;
      const jIt = inventoryAll.find(x => x.id === j.inventory_item_id);
      if (jIt && paperGroupKey(jIt) === key) otherPendingSheets += jobDeductionSheetsClient(j);
    });
  }
  const thisJobSheets = Math.round(rawNeed);
  const afterAll = fracPkts((balance - thisJobSheets - otherPendingSheets) / ps);

  let cls = 'stock-hint';
  if (balance <= 0) cls += ' out';
  else if (neededPkts > availPkts) cls += ' low';
  hint.className = cls;
  let text = `Available: ${availPkts.toLocaleString()} ${unit}`;
  if (neededPkts > 0) {
    text += ` · Need: ${neededPkts.toLocaleString()} ${unit}`;
    if (neededPkts > availPkts) text += ` · Short by ${(neededPkts - availPkts).toLocaleString()}`;
    text += ` · After issuance: ${afterAll.toLocaleString()} ${unit}`;
  }
  hint.textContent = text;
}

