// ── Design Task Assignment form (owner, 2026-12-10) ── the blank paper form PRD/DS/001, printed from the button at the
// top of the Jobs page the same way as the Line Clearance form (a laptop prints the PDF straight away; a phone or tablet
// opens it to print from the PDF viewer). The print dialog fits it to the paper chosen (A4 or another size).
const DESIGN_FORM_PDF = '/forms/design-task-assignment-form.pdf?v=1';
function printDesignForm() {
  if (/Android|iPhone|iPad/i.test(navigator.userAgent || '')) { window.open(DESIGN_FORM_PDF, '_blank'); return; }
  let fr = document.getElementById('design-form-print-frame');
  if (fr) fr.remove();
  fr = document.createElement('iframe');
  fr.id = 'design-form-print-frame';
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  fr.onload = () => {
    setTimeout(() => {
      try { fr.contentWindow.focus(); fr.contentWindow.print(); }
      catch (e) { window.open(DESIGN_FORM_PDF, '_blank'); }
    }, 300);
  };
  fr.src = DESIGN_FORM_PDF;
  document.body.appendChild(fr);
}

// Bulk "Process to CTP" (owner, 2026-10-09): every ticked New Job, one
// confirmation, the same server call as the single button, one job at a
// time; any that fail are named at the end and stay ticked.
async function processSelectedToCtp() {
  if (!canStageForward()) { notify('Only Production Manager / Admin can process jobs to CTP.'); return; }
  const ids = [...selectedNewJobIds].filter(id => { const j = jobs.find(x => x.id === id); return j && isNewJob(j); });
  if (!ids.length) { notify('Tick the New Jobs to process first.'); return; }
  const ok = await confirmDialog({
    title: `Process ${ids.length} job${ids.length === 1 ? '' : 's'} to CTP?`,
    message: `${ids.map(id => 'E-' + id).join(', ')}\n\nThey will move into the CTP queue. The CTP operator can then pick them up and start making plates.`,
    confirmText: 'Process to CTP',
  });
  if (!ok) return;
  showSaving(true);
  const done = [], failed = [];
  for (const id of ids) {
    try {
      const updated = await api('POST', `/api/jobs/${id}/process-to-ctp`);
      const idx = jobs.findIndex(x => x.id === id);
      if (idx >= 0) jobs[idx] = updated;
      selectedNewJobIds.delete(id);
      done.push(id);
    } catch (e) { failed.push(`E-${id}: ${e.message}`); }
  }
  showSaving(false);
  render();
  if (failed.length) {
    await alertDialog({ title: `${done.length} moved to CTP, ${failed.length} not moved`, message: failed.join('\n'), kind: 'warn' });
  } else {
    notify(`${done.length} job${done.length === 1 ? '' : 's'} moved to CTP queue`);
  }
}

function toggleJobSelect(id, on) {
  if (on) selectedNewJobIds.add(id); else selectedNewJobIds.delete(id);
  // Cheap update — just refresh the bar count + the affected card's
  // highlight class. Avoid a full render so the row scroll position stays.
  renderNewJobsBulkBar();
  document.querySelectorAll(`.job-card, .job-tile`).forEach(el => {
    const idAttr = el.querySelector(`input[type="checkbox"][onchange*="toggleJobSelect(${id},"]`);
    if (idAttr) el.classList.toggle('is-selected', on);
  });
}

function selectAllNewJobs() {
  const filtered = sortJobsForView(getFiltered()).filter(view === 'ctp' ? isCtpQueue : isNewJob);
  for (const j of filtered) selectedNewJobIds.add(j.id);
  render();
}

function clearNewJobSelection() {
  selectedNewJobIds.clear();
  render();
}

function renderJobsCompact() {
  const filtered = sortJobsForView(jobsListRows());
  const el = document.getElementById('jobs-list');
  const elsewhere = searchElsewhereHtml();
  if (!filtered.length) {
    el.innerHTML = elsewhere || `<div class="empty">${jobs.length===0?'No jobs yet. Click <b>+ New Job</b> to create the first job card.':(oldJobsWanted() ? 'No match in the current jobs.' : 'No jobs match this filter.')}<div id="job-missing-trace"></div></div>`;
    if (!elsewhere) explainMissingJob();   // a searched-for job number gets an explanation, not a shrug
    jobsPagerHide();
    return;
  }
  const seenGroupsC = new Set();
  // A MIL group normally collapses to ONE tile carrying the group's oldest
  // in-progress job (groupRepresentative), and its other members render as
  // nothing at all. That makes a member impossible to find by its own
  // number: searching E-667 drew the group tile under, say, E-640, so the
  // job asked for never appeared and read as missing. A search overrides
  // the collapsing and shows the matched jobs as themselves.
  const searching = jobsSearchActive() || filterPmChecked || !!filterStatCard;
  jobsListDraw(el, elsewhere, filtered, j => {
    if (j.stock_group_name) {
      if (seenGroupsC.has(j.stock_group_name)) return '';
      seenGroupsC.add(j.stock_group_name);
      const gJobs = jobs.filter(x => x && x.stock_group_name === j.stock_group_name && !x.deleted_at);
      // A search shows the whole MIL, naming the member(s) it matched -
      // see milSearchHitHtml (owner, 2026-10-05).
      const hits = searching ? filtered.filter(x => x.stock_group_name === j.stock_group_name).map(x => x.id) : null;
      return renderGroupTileCompact(j.stock_group_name, gJobs, hits);
    }
    return j._slim ? oldJobLoadingHtml(j) : renderJobRowCompact(j);
  });
}

// Every recorded delivery of a job, read-only, with the same fields as the
// job card's Record Delivery ledger: date, cartons, PO, Batch, E-FBR, MSI,
// Invoice No. (Delivery Challan on shade cards), rate and sale tax (only for
// roles that see pricing), who recorded it and any linked job. Newest first;
// the latest 3 show, the rest behind "Show all". '' when nothing is shipped.
function tileDeliveryRecordsHtml(j) {
  const list = Array.isArray(j && j.deliveries) ? j.deliveries : [];
  // The shade card's own deliveries, in pink under the job's.
  const sc = shadeDeliveriesOf(j);
  const scHtml = sc.length ? `<div class="tdr" style="background:#fdf2f8;border-color:#f9a8d4;">
    <div class="tdr-head" style="color:#9d174d;"><span>Shade card deliveries (${sc.length})</span></div>
    ${sc.map(d => `<div class="tdr-row"><b>${esc(fmtDMY(d.date) || d.date || '')}</b><span style="font-weight:700;">${(parseFloat(d.cartons) || 0).toLocaleString()} copies</span><span><span class="tdr-l">Challan</span> ${esc(d.notes || '')}</span>${d.by ? `<span class="tdr-l">by ${esc(String(d.by).includes('@') ? userLabel(d.by) : d.by)}</span>` : ''}</div>`).join('')}
  </div>` : '';
  if (!list.length) return scHtml;
  const shade = isShadeOnly(j);
  const unit = shade ? 'copies' : 'unit cartons';
  const seePricing = hasPerm('job_btn_pricing', 'view');
  const num = (v) => parseFloat(String(v || '').replace(/[^0-9.\-]/g, '')) || 0;
  const booked = num(j.qty);
  const shipped = totalDeliveredCartons(j);
  const left = booked ? Math.max(0, booked - shipped) : 0;
  // Carton Shipper: each delivery's own (owner, 2026-10-08), added up; a job
  // recorded before that keeps its one job figure (see deliveryShipper).
  const shipper = shade ? 0 : jobShipperTotal(j);
  const f = (label, val) => (val === '' || val === null || val === undefined) ? '' : `<span><span class="tdr-l">${label}</span> ${val}</span>`;
  const sorted = list.map((d, i) => ({ d, i })).sort((a, b) => {
    const ta = a.d && a.d.date ? new Date(a.d.date).getTime() : 0;
    const tb = b.d && b.d.date ? new Date(b.d.date).getTime() : 0;
    return (tb - ta) || (b.i - a.i);
  });
  const row = ({ d, i }) => {
    const sp = seePricing && !shade ? shipmentPricing(j, d) : null;
    const inv = deliveryChallanText(d);
    return `<div class="tdr-row">
      <b>${esc(d.date ? (fmtDMY(d.date) || d.date) : '—')}</b>
      <span style="font-weight:700;">${num(d.cartons).toLocaleString()} ${unit}</span>
      ${shade ? '' : f('PO', esc(d.po_no || ''))}
      ${shade ? '' : f('Batch', esc(d.batch_no || ''))}
      ${shade ? '' : f('E-FBR', esc(d.fbr_no || ''))}
      ${shade ? '' : f('MSI', esc(d.msi_no || ''))}
      ${!shade && deliveryShipper(j, i).value > 0 ? f('Carton Shipper', deliveryShipper(j, i).value.toLocaleString()) : ''}
      ${f(shade ? 'Challan' : 'Invoice', esc(inv))}
      ${sp && sp.rate !== null ? f('Rate', `<span style="${sp.override ? RATE_OVERRIDE_STYLE : ''}">${fmtRate(sp.rate)}</span>`) : ''}
      ${sp ? f('Tax', esc(String(sp.tax)) + '%') : ''}
      ${d.linked_job_id ? `<span style="background:#ede9fe;color:#5b21b6;font-size:9.5px;font-weight:700;padding:0 5px;border-radius:999px;">with E-${esc(d.linked_job_id)}</span>` : ''}
      ${d.by ? `<span class="tdr-l" title="${esc(d.by)}">by ${esc(String(d.by).includes('@') ? userLabel(d.by) : d.by)}</span>` : ''}
    </div>`;
  };
  const VISIBLE = 3;
  const moreId = `tdr-more-${j.id}`;
  const hidden = sorted.slice(VISIBLE);
  return `<div class="tdr"${shade ? ' style="background:#fdf2f8;border-color:#f9a8d4;"' : ''}>
    <div class="tdr-head"${shade ? ' style="color:#9d174d;"' : ''}>
      <span>${shade ? 'Shade card deliveries' : 'Recorded deliveries'} (${list.length})</span>
      <span>${shipped.toLocaleString()}${booked ? ' / ' + booked.toLocaleString() : ''} ${unit} shipped${left ? ' · ' + left.toLocaleString() + ' left' : ''}${shipper > 0 ? ' · Carton Shipper ' + shipper.toLocaleString() : ''}</span>
    </div>
    ${sorted.slice(0, VISIBLE).map(row).join('')}
    ${hidden.length ? `<div id="${moreId}" style="display:none;">${hidden.map(row).join('')}</div>
      <button type="button" class="tdr-more" onclick="event.stopPropagation();const m=document.getElementById('${moreId}');const open=m.style.display!=='none';m.style.display=open?'none':'block';this.textContent=open?'Show all ${list.length} deliveries':'Show fewer';">Show all ${list.length} deliveries</button>` : ''}
  </div>${scHtml}`;
}

// Per-row template for the Jobs (compact) list — extracted so the
// Stock Group "View Jobs" modal can render each member with the exact
// same tile shape and no Track-view clock animation.
function renderJobRowCompact(j, opts) {
    const isGroupTile = !!(opts && opts.isGroupTile);
    const si = j.stage_index || 0;
    const done = isDone(j), blocked = isBlocked(j);
    const pending = j.issuance_status === 'pending';
    const partial = isPartialIssuance(j) || (j.issuance_status === 'issued' && hasSecondaryPending(j));
    const isNew = isNewJob(j);
    const isCtp = isCtpQueue(j);
    // Status badge: 'New Job' takes priority (the job isn't in the
    // production queue yet), then CTP (plates being made, pre-paper),
    // then 'Pending Stock' (true-pending only — never-issued), then stage.
    // Partial-issued jobs render their stage badge like any active job
    // and get a "Requires More Stock" badge stacked on top so it's clear
    // production is running but still needs more sheets. Pending top-up
    // requests stack their own badge alongside.
    // Partial-delivery treatment mirrors the card view: amber PARTIAL
    // pill replaces the plain stage badge, and the Delivered pill in the
    // pipeline gets the half-blue fill (below). Delivered badge also
    // carries the shipped cartons so the row shows how much went out.
    const bookedCartons = parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) || 0;
    const shippedFromLedger = totalDeliveredCartons(j);
    const shippedFromLegacy = parseFloat(String(j.delqty || '').replace(/[^0-9.\-]/g, '')) || 0;
    const shippedCartons = shippedFromLedger || shippedFromLegacy;
    const remainingCartons = bookedCartons ? Math.max(0, bookedCartons - shippedCartons) : 0;
    const partialDelv = isPartialDelivery(j);
    const milLeft = isMilStockLeft(j);   // the same DELIVERED / READY chips, without the sign
    const partialPill = partialDelv || milLeft
      // No PO Qty (MIL sub jobs - owner, 2026-11-20: E-797) gets the same DELIVERED / READY chips, not a bare
      // PARTIAL DELIVERY badge that hid its Ready cartons. The PARTIAL DELIVERED sign leads them (owner, 2026-11-25).
      ? (partialDelv ? partialDeliveredSignHtml(j) + ' ' : '') + partialSegmentsHtml(j, bookedCartons || (parseFloat(String(j.cartonqty || '').replace(/[^0-9.-]/g, '')) || 0), shippedCartons)
      : '';
    const deliveredLabel = shippedCartons
      ? `Delivered — ${shippedCartons.toLocaleString()} cartons`
      : 'Delivered';
    // Partial-ready badge — yellow chip stacked alongside the stage
    // badge to flag "N cartons ready to ship now" while the job is
    // still officially at Pasting. Hidden once a real shipment is on
    // the books (partial delivery takes precedence).
    const partialReady = isPartialReady(j) && !partialDelv && !milLeft;
    const partialReadyBadge = partialReady
      ? ` <span class="badge" style="background:#16a34a;color:#fff;font-weight:800;letter-spacing:0.04em;white-space:nowrap;">READY - ${earlyReadyTotal(j).toLocaleString()}</span>`
      : '';
    // Companion IN PROCESS chip — see the card-view renderer for why.
    const partialInProcess = partialReady ? Math.max(0, bookedCartons - earlyReadyTotal(j) - shippedCartons) : 0;
    const partialInProcessBadge = partialInProcess > 0
      ? ` <span class="badge" style="background:#2563eb;color:#fff;font-weight:800;letter-spacing:0.04em;white-space:nowrap;">IN PROCESS - ${partialInProcess.toLocaleString()}</span>`
      : '';
    const readyTotalCL = si === 6 ? readyCartonsTotal(j) : 0;
    const readyLabelCL = readyTotalCL > 0
      ? `READY TO DELIVER - ${readyTotalCL.toLocaleString()}`
      : 'READY TO DELIVER';
    const badge0 = partialDelv || milLeft ? partialPill :
      isInDesign(j) ? designBadgeHtml(j) :
      isNew ? `<span class="badge badge-new">New Job</span>` :
      isCtp ? `<span class="badge badge-ctp">CTP</span>${ctpAwaitingStock(j) ? ' ' + jobStockBadge(j) : ''}` :
      pending ? jobStockBadge(j) :
      done ? `<span class="badge" style="background:var(--bf-delivered);color:var(--bf-delivered-text);font-weight:800;letter-spacing:0.04em;white-space:nowrap;">DELIVERED${shippedCartons ? ' - ' + shippedCartons.toLocaleString() : ''}</span>` :
      blocked ? `<span class="badge badge-blocked">Blocked</span>` :
      si === 0 && !j.stages?.[0] ? `<span class="badge badge-new">New</span>` :
      si === 6 ? `<span class="badge" style="background:#16a34a;color:#fff;font-weight:800;letter-spacing:0.04em;white-space:nowrap;">${readyLabelCL}</span>` :
      `<span class="badge badge-active">Stage ${si+1}/${STAGES.length}</span>`;
    const partialBadge = partial
      ? ` <span class="badge badge-more-stock">Stock Requested</span>`
      : '';
    const topupBadge = hasPendingPacketTopup(j)
      ? ` <span class="badge badge-extra-stock">Extra Stock Required</span>`
      : '';
    const badge = badge0 + partialBadge + topupBadge + partialReadyBadge + partialInProcessBadge;
    // Stage pipeline is meaningless for a New Job / CTP-queue job —
    // it hasn't entered production yet, so showing all the stage pills
    // invites clicking one and confusing the workflow. Hide until stock.
    // Pipeline: real STAGES pills PLUS one virtual "Pending Stock" pill
    // inserted between CTP (i=0) and Print (i=1). Clicking CTP or Pending
    // Stock resets the job to that state via dedicated endpoints (ledger
    // untouched). Regular stage pills use the existing moveToStage flow.
    const pending_ = (j.issuance_status === 'pending');
    const issued_  = (j.issuance_status === 'issued');
    // "Regressed" = last log entry was a manual send-back via the pipeline
    // pills (or move-back-to-ctp). Renders the current-stage pill in red
    // so it's obvious the job went backwards instead of forwards.
    const lastLog_ = jobLastLog(j);
    const regressed_ = !!(lastLog_ && /back to /i.test(String(lastLog_.notes || '')));
    // New Jobs and CTP jobs show the strip too (owner, 2026-12-22), with New and Design in front - click them to send
    // a job back there. Their production stages stay grey and do not move the job.
    const preProd_ = isNew || isCtp;
    const pipeline = preStagePillsHtml(j) + STAGES.map((s,i) => {
      let cls = 's-pending';
      const st = j.stages?.[i]?.status;
      if (isNew) cls = 's-pending';
      else if (st==='done') cls='s-done';
      // Print (i===1) is only "active" once paper has been issued — while
      // the job is still 'pending', Stock is active and Print stays muted.
      else if (i===si && !done && !(pending_ && i === 1)) {
        cls = blocked ? 's-blocked' : (regressed_ ? 's-blocked' : 's-active');
      }
      // Half-blue Delivered pill for partial deliveries — matches the
      // card view and the client tile.
      if (i === STAGES.length - 1 && partialDelv) cls = 's-partial';
      // Partial-ready: half-blue Ready pill when Pasting saved some
      // cartons but hasn't advanced the job to Ready yet.
      const readyIdxCL = STAGES.indexOf('Ready to Deliver');
      if (i === readyIdxCL && partialReady && cls === 's-pending') cls = 's-partial-ready';
      // Fully at Ready to Deliver: paint the Ready pill green and show cartons sum.
      if (i === readyIdxCL && si === 6 && cls === 's-active') cls = 's-done';
      const readyIdx = STAGES.indexOf('Ready to Deliver');
      const handler = (i === 0)
        ? (isNew ? `processJobToCtp(${j.id}, 'ctp')` : `moveJobToCtp(${j.id})`)
        : preProd_ ? `stagePillNotYet(${j.id})`
        : (i === STAGES.length - 1
            ? `moveToDeliveredAndEdit(${j.id})`
            : (i === readyIdx
                ? `moveToReadyAndEdit(${j.id})`
                : `moveToStage(${j.id},${i})`));
      const pill = `<span class="stage-pill ${cls}" title="${i === 0 && isNew ? 'Process to CTP' : 'Move to ' + esc(s)}" onclick="${handler}" style="cursor:pointer">${SHORT[i]}</span>`;
      if (i === 1) {
        // Insert the virtual Pending Stock pill BEFORE Print.
        let psCls = 's-pending';
        if (issued_ || (si > 1)) psCls = 's-done';
        else if (pending_) psCls = regressed_ ? 's-blocked' : 's-active';
        // At CTP the Stock pill is "Process to Printing" (plates done -> Pending Stock).
        const psPill = `<span class="arrow">›</span><span class="stage-pill ${psCls}" title="${isCtp ? 'Process to Printing (Pending Stock)' : 'Send to Pending Stock'}" onclick="${isCtp ? `processJobFromCtp(${j.id})` : isNew ? `stagePillNotYet(${j.id})` : `moveJobToPendingStock(${j.id})`}" style="cursor:pointer">Stock</span>`;
        return `${psPill}<span class="arrow">›</span>${pill}`;
      }
      return `<span class="arrow">›</span>${pill}`;
    }).join('');
    const note = j.stages?.[si]?.notes;
    // Priority class — two-level scheme (Normal / Urgent). Anything legacy
    // (Low / Medium / High / Most Urgent) is mapped by normalizePriority.
    const priNorm = normalizePriority(j.priority);
    const pc = priNorm === 'Urgent' ? 'p-urgent' : 'p-normal';
    // Mirror the job card's joined Ready to Delivery Qty exactly:
    // ready unit cartons on the left, packets/cartons on the right.
    const tileParts = j.particulars || {};
    const readyCartonsRaw = String((tileParts.delivered_cartons_qty || {}).quantity || '').trim();
    const readyPacketsRaw = String((tileParts.ready_packets_qty || {}).quantity || '').trim();
    const readyFallback = readyCartonsTotal(j) || (isPartialReady(j) ? pastedCartonsTotal(j) : 0);
    const readyCartonsText = readyCartonsRaw || (readyFallback ? String(readyFallback) : '');
    const readyQtyForTile = readyPacketsRaw
      ? `${readyCartonsText} | ${readyPacketsRaw} Carton Shipper`
      : readyCartonsText;
    // Right-side panel holds only the Cut-to / offcut information.
    const sidePanel = j.cut_size
      ? `<div class="job-side"><div><div class="lbl">Cut to</div><div class="val">${esc(j.cut_size)}${j.offcut_size?` <span style="font-weight:500;">(offcut ${esc(j.offcut_size)})</span>`:''}</div></div></div>`
      : '';
    // MIL-group member tile (not the aggregate group tile itself): PO Qty
    // and PO No. swap to the per-shipment shipped qty + PO number instead
    // of the job's own fields — see milTileShipmentFacts().
    const milShipFacts = (j.stock_group_name && !isGroupTile) ? milTileShipmentFacts(j) : null;
    // Selection checkbox — shown on the New Jobs tab (view === 'new') and
    // the CTP tab (view === 'ctp'), and only for users who can print. Lets
    // the PM pick several jobs and batch-print them in one dialog. See
    // printSelectedJobs().
    const selBox = (((isNew && view === 'new') && (canPrintJobCard() || canStageForward())) || ((isCtp && view === 'ctp') && canPrintJobCard()))
      ? `<label class="job-select" title="Select this job for batch print / Process to CTP"><input type="checkbox" onclick="event.stopPropagation()" onchange="toggleJobSelect(${j.id}, this.checked)" ${selectedNewJobIds.has(j.id) ? 'checked' : ''}></label>`
      : '';
    return `
    <div ${isGroupTile ? '' : `id="cv-tile-${j.id}" `}class="job-card ${pc} ${pending?'is-pending':''} ${done?'is-done':''} ${!isGroupTile && isPmChecked(j)?'pm-checked':''} ${selectedNewJobIds.has(j.id)?'is-selected':''}"${isGroupTile ? '' : ` onclick="onJobTileClick(event, ${j.id})" style="cursor:pointer;" title="Click to open Job Card"`}>
      ${tileDeliveryRecordsHtml(j)}
      <div class="job-top">
        <div class="job-meta">
          <div class="job-id-row">
            ${selBox}
            <span class="job-number-stack">
              <span class="job-id">#${j.id}</span>
              ${(j.stock_group_name || j.group_job_id) ? '<span class="mil-sign">MIL</span>' : ''}
              ${isGroupTile ? '' : productSeqHtml(j)}
            </span>
            ${overDeliveredMarkHtml(j)}
            ${badge}
            ${isGroupTile ? '' : diCheckHtml(j) + pmCheckBoxHtml(j)}
            ${linkedJobBadgeHtml(j, false)}
            ${paperWaivedBadgeHtml(j)}
            ${priNorm === 'Urgent' ? '<span class="badge badge-urgent">URGENT</span>' : ''}
            ${j.is_shade_card ? '<span class="badge" style="background:#fce7f3;color:#9d174d;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;">Shade Card</span>' : ''}${deliveryPendingBadgeHtml(j)}
          </div>
          <div class="job-name">${esc(j.name)}</div>
          <!-- Sub-line: Company first, then Code. Keep the facts row brief;
               full production specifications remain in Edit / View. -->
          <div class="job-sub">${j.client?esc(j.client):''}${j.client && j.jobcode?' &middot; ':''}${j.jobcode?'<b>Code:</b> '+esc(j.jobcode):''}</div>
          <div class="job-facts">
            ${(() => { const rt = rateFactText(j); return rt ? `<span><b>Rate:</b> ${rt}</span>` : ''; })()}
            ${milShipFacts
              ? `<span><b>PO Qty:</b> ${milShipFacts.qtyLine} pcs</span>`
              : (j.qty?`<span><b>${isGroupTile?'Mil':'PO'} Qty:</b> ${esc(j.qty)} pcs</span>`:'')}
            ${milShipFacts
              ? `<span><b>PO No.:</b> ${milShipFacts.poLine}</span>`
              : (j.ref?`<span><b>PO No.:</b> ${esc(j.ref)}</span>`:'')}
            ${readyQtyForTile?`<span><b>Ready to Deliver Qty:</b> ${esc(readyQtyForTile)}</span>`:''}
            ${j.deadline?`<span><b>Deadline:</b> ${esc(fmtDMY(j.deadline))}${isDeadlinePassed(j) ? ' <span class="row-why">late</span>' : ''}</span>`:''}${poDateHtml(j, 'PO date:')}${poDueHtml(j, 'Due date:')}
          </div>
          ${note?`<div class="job-notes">${esc(note)}</div>`:''}
        </div>
        <div class="job-right">
          <div class="job-actions">
            ${newJobActionBtnHtml(j, 'btn btn-sm')}
            ${isCtp && !isInDesign(j) && seeBtn('job_btn_stage_moves') ? `<button class="btn btn-sm bf-next" style="font-weight:700;" onclick="processJobFromCtp(${j.id})" title="Plates are done. Move this job to Printing / Pending Stock so the store keeper can issue paper.">Process to Printing</button>` : ''}
            ${(partialDelv || milLeft || canCloseUcPending(j)) && seeBtn('job_btn_stage_moves') ? `<button class="btn btn-sm bf-delivery" style="font-weight:700;" onclick="finalizeAsDelivered(${j.id})" title="Close this job as Delivered without shipping the remaining cartons.">Finalize as Delivered</button>` : ''}
            ${canReopenDelivery(j) && seeBtn('job_btn_stage_moves') ? `<button class="btn btn-sm bf-delivery" style="font-weight:700;" onclick="undoFinalizeDelivery(${j.id})" title="Send this job back to Partially Delivered so the remaining / Ready cartons can be shipped.">Back to Partial Delivery</button>` : ''}
            ${processWithoutPaperBtnHtml(j)}
            ${offcutQueueJobBtnHtml(j)}
            ${pattiIssueBtnHtml(j)}
            <button class="btn btn-sm" onclick="openEdit(${j.id})" title="Open the job card to view or edit its details. Stage advances by clicking the stage pills above.">Edit / View</button>
            <button class="btn btn-sm" onclick="openHistory(${j.id})">History</button>
            <button class="btn btn-sm ceo-hide" onclick="openDuplicateJob(${j.id})" title="Make a new job card pre-filled with this job's data — useful for repeat orders.">Duplicate</button>
            ${seeBtn('job_btn_link') ? (j.linked_job_id
              ? `<button class="btn btn-sm ceo-hide" onclick="openLinkJobPicker(${j.id})" title="Add another job to this link set (${esc(linkSetLabel(j))})">+ Link</button>
                 <button class="btn btn-sm ceo-hide" onclick="unlinkJob(${j.id})" title="Take E-${j.id} out of the link set (${esc(linkSetLabel(j))}) — the others stay linked">Unlink</button>`
              : `<button class="btn btn-sm ceo-hide" onclick="openLinkJobPicker(${j.id})" title="Link this job with another job card printed together on the same run">Link Job</button>`) : ''}
            ${canPrintJobCard() ? `<button class="btn btn-sm ${(j.print_count || 0) > 0 ? 'is-printed' : ''}" onclick="printJobCard(${j.id})" title="${(j.print_count || 0) > 0 ? `Printed ${j.print_count} time${j.print_count===1?'':'s'}${j.last_printed_at?' · last '+fmtDMYT12(j.last_printed_at):''}` : 'Print job card'}">Print</button>` : ''}
            ${!done?`<button class="btn btn-sm btn-danger ceo-hide" onclick="toggleBlock(${j.id})">${blocked?'Unblock':'Block'}</button>`:''}
            ${seeBtn('job_btn_delete')?`<button class="btn btn-sm btn-danger" onclick="deleteJob(${j.id})" title="Admin only">Delete</button>`:''}
          </div>
          ${(()=>{ const d = jobDaysInProduction(j); const y = jobYieldParts(j);
            const chips = isGroupTile ? ((opts && opts.groupChips) || '') : jobChipsHtml(j);
            const stats = (d === '—' && !y) ? '' : `<div class="job-day-stats">
              ${d !== '—' ? `<div><span class="jds-lbl">Day</span><span class="jds-val"${isDeadlinePassed(j) ? ' style="color:#dc2626;"' : ''}>${esc(d)}</span></div>` : ''}
              ${y ? `<div><span class="jds-lbl">Yield</span><span class="jds-val">${esc(y.pct)}</span><span class="jds-formula">${esc(y.formula)}</span></div>` : ''}
            </div>`;
            return (chips || stats) ? `<div class="job-status-row">${stats}${chips}</div>` : ''; })()}
          ${sidePanel}
        </div>
      </div>
      ${overIssueBannerHtml(j)}
      <div class="job-pipe-row" style="display:flex;align-items:center;gap:10px;">
        <div class="pipeline" style="flex:1 1 auto;min-width:0;">${pipeline}</div>
        ${(seeBtn('job_btn_record_delivery') && (!done && (canDeliverNow(j) || j.is_shade_card) || isShadePending(j))) ? `<div class="tile-record-delivery" style="flex:0 0 auto;display:flex;gap:8px;align-items:center;">

          ${j.linked_job_id ? `<button class="btn btn-sm ceo-hide finance-allow bf-delivery" style="font-weight:700;" onclick="openDeliverLinkedModal(${j.id})" title="Ship this job together with linked Job E-${j.linked_job_id} under one challan">Deliver Linked (with E-${j.linked_job_id})</button>` : ''}
          ${shadeDeliveryBtnHtml(j, `openEditWithDelivery(${j.id}, true)`)}
          ${!isShadeOnly(j) && !done && canDeliverNow(j) ? `<button class="btn btn-sm ceo-hide finance-allow bf-delivery" style="font-weight:700;" onclick="openEditWithDelivery(${j.id})" title="Jump straight to the delivery ledger to record a shipment">Record Delivery</button>` : ''}
        </div>` : ''}
      </div>
    </div>`;
}

// ── Card grid view ───────────────────────────────────────────
function renderJobsCards() {
  const filtered = sortJobsForView(getFiltered());
  const el = document.getElementById('jobs-list');
  const elsewhere = searchElsewhereHtml();
  if (!filtered.length) {
    el.innerHTML = elsewhere || `<div class="empty">${jobs.length===0?'No jobs yet. Click <b>+ New Job</b> to create the first job card.':(oldJobsWanted() ? 'No match in the current jobs.' : 'No jobs match this filter.')}<div id="job-missing-trace"></div></div>`;
    if (!elsewhere) explainMissingJob();   // a searched-for job number gets an explanation, not a shrug
    jobsPagerHide();
    return;
  }
  const seenGroups = new Set();
  const searching = jobsSearchActive() || filterPmChecked || !!filterStatCard;   // see renderJobsCompact
  el.innerHTML = elsewhere + filtered.map(j => {
    if (j.stock_group_name) {
      if (seenGroups.has(j.stock_group_name)) return '';
      seenGroups.add(j.stock_group_name);
      const gJobs = jobs.filter(x => x && x.stock_group_name === j.stock_group_name && !x.deleted_at);
      const hits = searching ? filtered.filter(x => x.stock_group_name === j.stock_group_name).map(x => x.id) : null;
      return renderGroupTile(j.stock_group_name, gJobs, hits);
    }
    return renderJobCard(j);
  }).join('');
}

// The green "Issue Stock" / red "Waiting for Stock" button. Shared shape with
// the compact view's inline logic: green when the linked inventory item has
// enough sheets, red+warning when short, neutral hint when no paper linked.
// Stock-state badge for a pending job. 'Pending Stock' always shows (so the
// job still reads as pending - owner, 2026-10-08); a short paper adds a
// second badge beside it:
//   - on-hand >= need (or no inventory linked yet): 'Pending Stock' alone
//   - on-hand = 0:                                  + red    'Out of Stock'
//   - 0 < on-hand < need:                           + yellow 'Low Stock'
function jobStockBadge(j) {
  // Partial-issued jobs already have real sheets on the floor — the shop
  // just needs more to finish. "Requires More Stock" reads clearly for
  // this case, whereas "Low Stock" implies the whole issuance is short.
  if (isPartialIssuance(j)) {
    return '<span class="badge badge-more-stock">Stock Requested</span>';
  }
  const invIt = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  // Store keeper can issue from ANY brand in the paper group (see
  // issueStock's split popup) — pool the whole group's balance, not just
  // the linked "representative" item, matching the Pending Stock tab's
  // Issue Stock button and updateStockHint's "Available:" figure. Using
  // just the one item's balance here made a job read "Low Stock" whenever
  // ITS brand happened to be short, even with plenty in another brand.
  const have = invIt ? paperGroupMembers(invIt).reduce((a, x) => a + (x.current_balance || 0), 0) : 0;
  const need  = jobStockNeedSheets(j);
  const pendingBadge = '<span class="badge badge-pending">&#9201; Pending Stock</span>';
  if (!invIt || !need || have >= need) return pendingBadge;
  if (have <= 0) {
    return pendingBadge + ' <span class="badge badge-out-of-stock">&#9888; Out of Stock</span>';
  }
  return pendingBadge + ' <span class="badge badge-low-stock">&#9888; Low Stock</span>';
}

// The sheets of paper a pending job still needs from its paper item (owner, 2026-11-11): what is still
// owed after a partial issue, else its packets in sheets less offcut / 2nd / 3rd paper
// (jobFreshNeedSheets); the job card's Sheets only when it has no packets.
function jobStockNeedSheets(j) {
  const owed = typeof partialPendingSheets === 'function' ? partialPendingSheets(j) : 0;
  if (owed > 0) return owed;
  const fresh = jobFreshNeedSheets(j);
  if (fresh > 0) return fresh;
  return parseFloat(j.sheets) || 0;
}
// Offcut issuance shortcut (owner, 2026-11-17): every job waiting for offcut paper - its paper, or a 2nd / 3rd paper
// that is offcut - with what it still needs. The Jobs tab's "Offcut Issuance" button opens them, each with its Issue.
// Issue Patti Stock on the job (owner, 2026-12-12): a job whose paper (or 2nd / 3rd paper) is a Patti item and still
// owes it gets the button on its tile - the PM issues it, not the store (it stays out of Inventory's Pending Stock).
// Patti only (owner, 2026-12-12): an OFFCUT paper (one that came off a job) is issued by the store as before.
function pattiIssueRows(j) { return offcutIssueQueue([j]).filter(x => isPattiItem(x.it)); }
function canIssuePatti() { return isSuperAdmin() || hasPerm('inv_btn_add_patti'); }
const PATTI_BTN_STYLE = 'background:var(--bf-stockout);border-color:var(--bf-stockout-border);color:var(--bf-stockout-text);font-weight:700;';   // button family: Stock out (issuing)
function pattiIssueBtnHtml(j) {
  if (!j || !canIssuePatti()) return '';
  return pattiIssueRows(j).map(x => `<button class="btn btn-sm ceo-hide" style="${PATTI_BTN_STYLE}" onclick="event.stopPropagation(); issueStock(${j.id}${x.src ? `, '${x.src}'` : ''})" title="This job's ${x.ord ? x.ord + ' ' : ''}paper is Patti - issue it">Issue Patti Stock${x.ord ? ` (${x.ord} paper)` : ''}</button>`).join('');
}
// Stock the store issues from Inventory's Pending Stock: a job that only owes Patti is left out - the PM issues it.
function invPendingForStore(j) {
  if (!invPendingQueued(j)) return false;
  const p = j.particulars || {};
  const itm = id => id ? inventoryAll.find(i => i.id === Number(id)) : null;
  const owed = [];
  if (j.issuance_status === 'pending' || ctpAwaitingStock(j) || partialPendingSheets(j) > 0) owed.push(itm(j.inventory_item_id));
  if (p.secondary_paper && secondaryPendingSheets(j, 'secondary_paper') > 0) owed.push(itm(p.secondary_paper.inventory_item_id));
  if (p.third_paper && secondaryPendingSheets(j, 'third_paper') > 0) owed.push(itm(p.third_paper.inventory_item_id));
  return !owed.length || owed.some(it => !(it && isPattiItem(it)));
}
function offcutIssueQueue(list) {
  const out = [];
  for (const j of (list || jobs || [])) {
    if (!j || j.deleted_at) continue;
    const mainIt = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
    const owed = j.issuance_status === 'pending' || (typeof partialPendingSheets === 'function' && partialPendingSheets(j) > 0);
    if (mainIt && mainIt.is_offcut && owed) { const owedSheets = jobStockNeedSheets(j); if (owedSheets > 0) out.push({ j, src: '', ord: '', it: mainIt, need: owedSheets }); }
    for (const [key, src, ord] of [['secondary_paper', 'secondary', '2nd'], ['third_paper', 'third', '3rd']]) {
      const ref = (j.particulars || {})[key];
      const it = ref && ref.inventory_item_id ? inventoryAll.find(x => x.id === Number(ref.inventory_item_id)) : null;
      const need = it && it.is_offcut && typeof secondaryPendingSheets === 'function' ? secondaryPendingSheets(j, key) : 0;
      if (need > 0) out.push({ j, src, ord, it, need });
    }
  }
  return out.sort((x, y) => y.j.id - x.j.id);
}
function canUseOffcutShortcut() { return canIssueOffcutStock() && seeBtn('inv_btn_offcut_issuance'); }
function updateOffcutIssueBtn() {
  const b = document.getElementById('offcut-issue-btn');
  if (!b) return;
  if (!canUseOffcutShortcut()) { b.style.display = 'none'; return; }
  b.style.display = '';
  const n = offcutIssueQueue().length;
  const c = document.getElementById('offcut-issue-n');
  if (c) { c.textContent = n; c.style.display = n ? '' : 'none'; }
}
function openOffcutIssueList() {
  const q = offcutIssueQueue();
  const fmtP = v => Number.isInteger(v) ? String(v) : String(+v.toFixed(2));
  const rows = q.map(x => {
    const ps = packetSize(x.it.paper_type), unit = packetUnitLabel(x.it.paper_type).toLowerCase();
    const have = paperGroupMembers(x.it).reduce((a, i) => a + (+i.current_balance || 0), 0);
    const enough = have >= x.need;
    return `<tr>
      <td style="padding:7px 8px;border-bottom:1px solid var(--border);"><a onclick="closeModal(); openEdit(${x.j.id})" style="font-weight:700;cursor:pointer;text-decoration:underline;">E-${x.j.id}</a> ${esc(x.j.name || '')}<div style="font-size:11px;color:var(--text2);">${esc(x.j.client || '')}</div></td>
      <td style="padding:7px 8px;border-bottom:1px solid var(--border);">${x.ord ? `<b>${x.ord} paper</b> · ` : ''}${esc([x.it.paper_type, x.it.size, x.it.gsm ? x.it.gsm + 'gsm' : ''].filter(Boolean).join(' '))}${x.it.brand ? ' · ' + esc(x.it.brand) : ''}</td>
      <td style="padding:7px 8px;border-bottom:1px solid var(--border);text-align:right;white-space:nowrap;font-weight:700;">${fmtP(x.need / ps)} ${unit}</td>
      <td style="padding:7px 8px;border-bottom:1px solid var(--border);text-align:right;white-space:nowrap;color:${enough ? '#166534' : '#b91c1c'};">${fmtP(have / ps)} ${unit}</td>
      <td style="padding:7px 8px;border-bottom:1px solid var(--border);text-align:right;"><button class="btn btn-sm" style="${OFFCUT_BTN_STYLE}" data-acc="inv_btn_offcut_issuance" onclick="closeModal(); issueStock(${x.j.id}${x.src ? `, '${x.src}'` : ''})">Issue</button></td>
    </tr>`;
  }).join('');
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2>Offcut Issuance</h2>
    ${q.length ? `<div class="table-box"><table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="color:var(--text2);font-size:11px;text-transform:uppercase;letter-spacing:.03em;">
        <th style="text-align:left;padding:6px 8px;border-bottom:2px solid var(--border);">Job</th>
        <th style="text-align:left;padding:6px 8px;border-bottom:2px solid var(--border);">Offcut</th>
        <th style="text-align:right;padding:6px 8px;border-bottom:2px solid var(--border);">Needs</th>
        <th style="text-align:right;padding:6px 8px;border-bottom:2px solid var(--border);">In stock</th>
        <th style="border-bottom:2px solid var(--border);"></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : '<div class="empty">No job is waiting for offcut paper.</div>'}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
}
