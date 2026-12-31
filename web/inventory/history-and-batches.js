// ── Job History: Reverse (owner, 2026-10-12) ──────────────────────
// Lines that can be undone get a Reverse button; the reverse is logged as a
// new line (metadata.reverses_audit_id) and the original then shows
// "Reversed". A reverse itself is not reversible - make the change again.
let jhRevRows = {};
const JH_REVERSIBLE = {
  'job.delivery.remove':        { perm: 'job_btn_delete_delivery', ok: m => !!(m.removed && typeof m.removed === 'object'), what: 'puts this delivery back on the job' },
  'job.delivery.add':           { perm: 'job_btn_delete_delivery', ok: m => m.cartons !== undefined, what: 'removes this delivery from the job again' },
  'job.delivery.edit':          { perm: 'job_btn_pricing',         ok: m => !!m.field && m.index !== undefined && m.index !== null, what: 'puts the old value back on that delivery' },
  'job.pricing.update':         { perm: 'job_btn_pricing',         ok: m => 'prior_tax_pct' in m, what: 'puts the old rate and sale tax back' },
  'job.cartons_packets.update': { perm: 'job_btn_pricing',         ok: m => 'prior' in m, what: 'puts the old Carton Shipper back' },
  'job.update':                 { perm: 'job_btn_edit',            ok: m => !!(m.revert && (m.revert.reversible || m.revert.paper_resync || m.revert.why === 'it changed issued paper')), what: 'puts the job card fields back as they were (an issued-paper change: the over-issue decisions made since are undone and the over-issue / owed paper worked out again)' },
  // (owner, 2026-11-26) - the server checks each one's own row too.
  'job.over_issue.decide':      { perm: 'job_btn_over_issue',      ok: () => true, what: 'undoes this decision (a Send as Offcut / Send to Store comes off the Offcut queue, a Use in job comes off the job\'s packets) - the over-issue waits for a decision again' },
  'job.packets_topup.approve':  { perm: 'inv_btn_stock_out',       ok: () => true, what: 'puts the top-up\'s stock back - the request waits again' },
  'job.packets_topup.reject':   { perm: 'inv_btn_stock_out',       ok: () => true, what: 'the top-up request waits again' },
  'job.packets_topup.request':  { perm: 'job_btn_extra_packets',   ok: () => true, what: 'withdraws the top-up request (while it still waits)' },
  'job.ready_wasted':           { perm: 'job_btn_edit',            ok: () => true, what: 'puts the wasted Ready cartons back in Ready (a job it closed goes back to Ready to Deliver)' },
  'job.process_without_paper':  { perm: 'job_btn_process_without_paper', ok: () => true, what: 'the job waits for its paper again (back in Pending Stock / its paper owed again)' },
  'job.warning_ignored':        { perm: null,                      ok: () => true, what: 'shows the warning on the job again' },
};
// One delivery entry in words (cartons, Carton Shipper, Invoice No., PO, Batch, date).
function deliveryFactsLine(d) {
  if (!d || typeof d !== 'object') return '';
  const n = parseFloat(String(d.cartons || '').replace(/[^0-9.\-]/g, ''));
  const inv = deliveryChallanText(d);
  return [
    `${Number.isFinite(n) ? n.toLocaleString() : (d.cartons || '?')} cartons`,
    d.cartons_packets !== null && d.cartons_packets !== undefined && d.cartons_packets !== '' ? `Carton Shipper ${d.cartons_packets}` : '',
    inv ? `Invoice No. ${inv}` : '',
    d.po_no ? `PO ${d.po_no}` : '',
    d.batch_no ? `Batch ${d.batch_no}` : '',
    d.date ? `dated ${fmtDMY(String(d.date).slice(0, 10))}` : '',
  ].filter(Boolean).join(' · ');
}
let jhRevByAudit = new Map();
function jhReverseHtml(jobId, a, reversedIds) {
  const m = (a && a.metadata) || {};
  // Older delivery lines only said "#3" - show what that delivery was.
  const facts = a.action === 'job.delivery.remove' && m.removed && !/Invoice No\.|Carton Shipper|cartons,/.test(a.summary || '')
    ? `<div style="font-size:12px;color:var(--text);margin-top:2px;">Delivery: <b>${esc(deliveryFactsLine(m.removed))}</b></div>` : '';
  if (m.reverses_audit_id) return facts;
  if (reversedIds.has(Number(a.id))) {
    const rv = jhRevByAudit.get(Number(a.id));
    const when = rv ? ` on ${fmtDMY(localDateISO(new Date(rv.created_at)))} ${fmtTime12(rv.created_at)}${jhWho(rv) ? ' by ' + jhWho(rv) : ''}` : '';
    return facts + `<div style="margin-top:3px;"><span style="display:inline-block;background:#e5e7eb;color:#374151;font-size:10.5px;font-weight:700;padding:1px 8px;border-radius:999px;">&#8634; Reversed${esc(when)}</span></div>`;
  }
  const r = JH_REVERSIBLE[a.action];
  if (!r) return facts;
  // An edit that changed issued paper is reversible now (owner, 2026-11-26) - the server puts the paper right too.
  if (a.action === 'job.update' && m.revert && !m.revert.reversible && !m.revert.paper_resync && m.revert.why !== 'it changed issued paper') {
    return facts + `<div style="font-size:11px;color:var(--text2);margin-top:2px;">Can't be reversed here - ${esc(m.revert.why || 'it moved stock')}; change it back on the job card.</div>`;
  }
  if (!r.ok(m) || !(isSuperAdmin() || ((!r.perm || hasPerm(r.perm)) && seeBtn('job_btn_history_reverse')))) return facts;
  return facts + `<div style="margin-top:4px;"><button class="btn btn-sm ceo-hide bf-delete" style="font-weight:600;padding:2px 9px;font-size:11px;" onclick="event.stopPropagation(); reverseJobHistory(${jobId}, ${a.id})" title="Undo this change - ${esc(r.what)}">Reverse</button></div>`;
}
async function reverseJobHistory(jobId, auditId) {
  const a = jhRevRows[auditId];
  if (!a) return;
  const m = a.metadata || {};
  const r = JH_REVERSIBLE[a.action] || {};
  const ok = await confirmDialog({
    title: 'Reverse this change?',
    message: `${a.summary}\n\nThis ${r.what || 'undoes it'}. The reverse is recorded in History too.`,
    confirmText: 'Reverse',
    danger: true,
  });
  if (!ok) return;
  const norm = v => (v === null || v === undefined) ? '' : String(v).trim();
  showSaving(true);
  try {
    let updated;
    if (a.action === 'job.delivery.edit') {
      const j = jobs.find(x => x.id === jobId);
      const d = j && Array.isArray(j.deliveries) ? j.deliveries[m.index] : null;
      if (!d) throw new Error('That delivery is no longer on the job.');
      const cur = norm(d[m.field]), after = norm(m.after);
      const same = cur === after || (cur !== '' && after !== '' && Number(cur) === Number(after));
      if (!same) throw new Error('That delivery was changed again since - change it back on the job card instead.');
      updated = await apiWithReason('PATCH', `/api/jobs/${jobId}/deliveries/${m.index}`, { field: m.field, value: norm(m.before), reverses_audit_id: a.id });
    } else if (a.action === 'job.pricing.update') {
      updated = await api('PATCH', `/api/jobs/${jobId}/pricing`, { rate: m.prior_rate ?? '', tax_pct: m.prior_tax_pct ?? 0, reverses_audit_id: a.id });
    } else if (a.action === 'job.cartons_packets.update') {
      updated = await api('PATCH', `/api/jobs/${jobId}/cartons-packets`, { cartons_packets: m.prior ?? '', reverses_audit_id: a.id });
    } else {
      updated = await apiWithReason('POST', `/api/jobs/${jobId}/history/${a.id}/reverse`, {});
    }
    if (updated && updated.id) jobs = jobs.map(x => x.id === jobId ? { ...x, ...updated } : x);
    notify('Reversed');
    render();
    openHistory(jobId);
  } catch (e) { notify(e.cancelled ? e.message : 'Error: ' + e.message); }
  showSaving(false);
}

// A job's History, plain (owner, 2026-11-14): the job is already open, so its number / name / company are
// left out of each line; the tag is a word ("Edited", "Paper issued"), and an edit reads
// "2nd paper changed from 0 to 3 packets" - no "->" or "|".
function jhActionLabel(action) {
  const k = String(action || '');
  const map = { 'job.create': 'Created', 'job.update': 'Edited', 'job.station': 'Station', 'job.issue_stock': 'Paper issued', 'job.paper_reversed': 'Issue reversed', 'job.paper_to_offcut': 'Sent to store',
    'job.process_to_ctp': 'Sent to CTP', 'job.process_from_ctp': 'CTP done', 'job.delete': 'Archived', 'job.restore': 'Restored',
    'job.ready_wasted': 'Wasted', 'job.over_issue.decide': 'Over-issue decided', 'job.packets_topup.request': 'Top-up asked', 'job.packets_topup.approve': 'Top-up approved',
    'job.packets_topup.reject': 'Top-up rejected', 'job.process_without_paper': 'No paper', 'job.warning_ignored': 'Warning ignored',
    'job.packets_topup.into_packets': 'Top-up in packets' };
  if (map[k]) return map[k];
  const t = k.replace(/^job\./, '').replace(/[._]+/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Change';
}
// An Inventory item's Audit Log tags as words, not "INVENTORY.STOCK" (owner, 2026-11-26: short and to the point).
function invAuditLabel(action) {
  const map = { 'inventory.stock': 'Stock', 'inventory.correction': 'Corrected', 'inventory.create': 'Added', 'inventory.reverse': 'Reversed',
    'inventory.delete': 'Deleted', 'inventory.restore': 'Restored', 'inventory.update': 'Edited', 'inventory.tx.edit': 'Entry edited', 'inventory.edit_paper': 'Paper edited' };
  const k = String(action || '');
  if (map[k]) return map[k];
  const t = k.replace(/^inventory\./, '').replace(/[._]+/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Change';
}
function jhWho(a) {
  if (a.actor_name) return a.actor_name;
  const em = String(a.user_email || '').trim();
  if (!em) return 'system';
  return userLabel(em);
}
function jhPlainSummary(a, j) {
  const jIt = j && typeof inventoryAll !== 'undefined' ? inventoryAll.find(i => i.id === Number(j.inventory_item_id)) : null;
  let s = histPacketsText(a.summary || '', (jIt && jIt.paper_type) || (j && j.paper) || '');
  const reEsc = x => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (j) {
    const name = String(j.name || '').trim();
    const lead = '\\s*(?:for|of|to|on|in)?\\s*';
    if (name) s = s.replace(new RegExp(`${lead}(?:Job\\s+)?E-${j.id}\\s*[:\\-–]\\s*${reEsc(name)}`, 'gi'), '');
    s = s.replace(new RegExp(`${lead}(?:Job\\s+)?(?:E-|#)${j.id}\\b`, 'gi'), '');
    if (j.client) s = s.replace(new RegExp(`\\s*\\(${reEsc(String(j.client).trim())}\\)`, 'gi'), '');
  }
  s = s.replace(/^\s*[—:\-·,]\s*/, '').replace(/\s*[—:·,]\s*$/, '').trim();
  const clean = v => { const t = String(v || '').split('|').map(x => x.trim()).filter(x => x && x !== '(blank)').join(', '); return t || 'nothing'; };
  const changeLine = c => {
    const m = /^(.+?):\s*(.*?)\s*->\s*(.*)$/.exec(c.trim());
    return m ? `<b>${esc(m[1])}</b> changed from <b>${esc(clean(m[2]))}</b> to <b>${esc(clean(m[3]))}</b>` : esc(c.trim());
  };
  const cut = s.indexOf(' — ');
  const head = cut >= 0 ? s.slice(0, cut).trim() : s, rest = cut >= 0 ? s.slice(cut + 3).trim() : '';
  const cap = t => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  if (rest && rest.includes('->')) {
    const lines = rest.split(/;\s*/).filter(Boolean).map(changeLine);
    const top = head && !/^edited$/i.test(head) ? `<b>${esc(cap(head))}</b>` : '';
    return top + (lines.length === 1 && !top ? lines[0] : `<div style="margin-top:${top ? 2 : 0}px;">${lines.map(l => `<div>${l}</div>`).join('')}</div>`);
  }
  const text = rest ? `${cap(head)} — ${rest}` : cap(head);
  return `<b>${esc((text || s || '').replace(/\s*->\s*/g, ' → '))}</b>`;
}
function renderAuditFeed(rows, opts) {
  if (!rows || !rows.length) return '<div class="empty">No activity yet.</div>';
  const jobId = opts && opts.jobId;
  const jhJob = jobId ? (typeof jobs !== 'undefined' ? jobs : []).find(j => j.id === jobId) : null;
  // Stock In / Out Challan No. or Notes edits open the edited row.
  const invItemId = (opts && opts.invItemId) || null;
  const invItemPaperType = invItemId ? ((inventoryAll.find(i => i.id === invItemId) || {}).paper_type || '') : '';
  const isTxEdit = a => a && a.action === 'inventory.tx.edit' && a.metadata && Array.isArray(a.metadata.tx_ids) && a.metadata.tx_ids.length;
  rows.forEach(a => { if (isTxEdit(a)) txEditAuditRows[a.id] = a; });
  if (jobId) { jhAuditRows = {}; rows.forEach(a => { if (jhIsIssueEntry(a)) jhAuditRows[a.id] = a; }); }
  if (jobId) jhReissueAt = Math.max(0, ...rows.filter(a => a && JH_REISSUE_ACTIONS.includes(a.action)).map(a => Date.parse(a.created_at) || 0));
  // Job History: which lines were already reversed, and the Reverse button.
  const reversedIds = new Set(rows.map(a => a && a.metadata && a.metadata.reverses_audit_id).filter(Boolean).map(Number));
  // One row per reversal (owner, 2026-12-12): the reversed change says "Reversed on ... by ..."; its reversal line is
  // folded into it (one whose change is not in this list still shows).
  jhRevByAudit = new Map();
  if (jobId) {
    const here = new Set(rows.map(a => Number(a && a.id)));
    rows = rows.filter(a => {
      const r = Number(a && a.metadata && a.metadata.reverses_audit_id);
      if (r && here.has(r)) { jhRevByAudit.set(r, a); return false; }
      return true;
    });
  }
  if (jobId) rows.forEach(a => { jhRevRows[a.id] = a; });
  const revExtra = (a) => jobId ? jhReverseHtml(jobId, a, reversedIds) : '';
  const issueExtra = (a) => {
    if (!jobId || !jhIsIssueEntry(a)) return '';
    const job = (typeof jobs !== 'undefined' ? jobs : []).find(j => j.id === jobId);
    const papers = jhIssuePapers(a, job);
    const offcut = jhIsOffcutEntry(a, job);
    // New entries already name the paper in their text; older ones get it here.
    const showPaper = papers.length && !a._jhItems && !(a.metadata && Array.isArray(a.metadata.items) && a.metadata.items.length);
    return `${showPaper ? `<div style="font-size:12px;color:var(--text);margin-top:2px;">Paper: <b>${esc(papers.join(' + '))}</b></div>` : ''}${jhToOffcutBtns(jobId, a, job)}${jhIssueReverseBtn(jobId, a, job)}
      <div style="font-size:11.5px;color:#1d4ed8;margin-top:2px;">Open in the ${offcut ? 'Offcut' : 'Stock Out'} report &rarr;</div>`;
  };
  const groups = [];
  let curKey = null, curArr = null;
  rows.forEach(a => {
    const d = new Date(a.created_at);
    const key = d.toDateString();
    if (key !== curKey) { curKey = key; curArr = []; groups.push({ date: d, rows: curArr }); }
    curArr.push(a);
  });
  const dayHeader = d => d.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase();
  const timeOf = t => fmtTime12(t);
  return `<div class="audit-feed">${groups.map(g => `
    <div class="audit-day">
      <div class="audit-day-header">${esc(dayHeader(g.date))}</div>
      ${g.rows.map(a => {
        const link = jobId && jhIsIssueEntry(a);
        const txLink = !link && isTxEdit(a);
        // A reversed line and its reversal in yellow, as in the Inventory history (owner, 2026-11-26).
        const wasReversed = jobId && (a._jhReversed || reversedIds.has(Number(a.id)));
        const isReversal = jobId && !wasReversed && (a._jhReversal || (a.metadata && a.metadata.reverses_audit_id));
        return `
      <div class="audit-row${link || txLink ? ' cv-summary-row' : ''}${wasReversed ? ' jh-reversed' : ''}${isReversal ? ' jh-reversal' : ''}"${link ? ` onclick="jhOpenIssuance(${jobId}, ${a.id})" title="Open this issuance in its report" style="cursor:pointer;"` : txLink ? ` onclick="openTxEditInReport(${a.id}, ${invItemId || 'null'})" title="Open the edited entry in the Stock ${a.metadata.direction === 'in' ? 'In' : 'Out'} report" style="cursor:pointer;"` : ''}>
        <div class="audit-time">${timeOf(a.created_at)}</div>
        <div><span class="audit-tag-badge">${jobId ? esc(jhIsIssueEntry(a) ? jhIssueLabel(a, jhJob) : jhActionLabel(a.action)) : invItemId ? esc(invAuditLabel(a.action)) : esc(String(a.action || '').toUpperCase())}</span></div>
        <div class="audit-desc">${wasReversed && a._jhReversed ? '<span class="jh-rev-tag">REVERSED</span> ' : ''}${jobId ? jhPlainSummary(a, jhJob) : invItemId ? `<b>${esc(histPacketsText(a.summary || '', invItemPaperType))}</b>` : `<b>${esc(a.summary || '')}</b>`} <span class="audit-by">· by ${esc(jobId ? jhWho(a) : (a.actor_name || userLabel(a.user_email) || 'system'))}</span>${issueExtra(a)}${revExtra(a)}${isTxEdit(a) && !link ? `<div style="font-size:11.5px;color:#1d4ed8;margin-top:2px;">Open the edited entry in Stock ${a.metadata.direction === 'in' ? 'In' : 'Out'} &rarr;</div>` : ''}</div>
      </div>`;
      }).join('')}
    </div>`).join('')}</div>`;
}

// Field-edit audit trail for the item's History modal (paper_type/size/
// gsm/brand/threshold/supplier changes) — separate from the transaction
// ledger above, which only covers stock in/out/correction quantities.
async function loadInvAuditContent(id) {
  const el = document.getElementById('inv-audit-content');
  if (!el) return;
  try {
    const anchor = inventoryAll.find(x => x.id === id);
    const ids = anchor ? paperGroupMembers(anchor).map(x => x.id) : [id];
    const batches = await Promise.all(ids.map(itemId =>
      api('GET', `/api/audit?entity_type=inventory&entity_id=${itemId}`)
    ));
    const rows = batches.flat().sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    el.innerHTML = renderAuditFeed(rows, { invItemId: id });
  } catch(e) {
    el.innerHTML = 'Error: ' + e.message;
  }
}

// Saves a Stock In / Out row's Challan No. or Notes (all ids of a split
// issuance at once). The server logs it on the paper's History.
async function saveTxRef(direction, ids, field, value) {
  try {
    if (field === 'date' && !value) { loadStockMovement(direction); return; }
    const r = await api('POST', '/api/inventory/tx-ref', { ids, field, value });
    if (r && r.unchanged) return;
    // A new date can move the row in or out of the period and re-sorts the
    // list, so reload it (also refreshes the Late entry tag).
    if (field === 'date') { notify('Date saved'); loadStockMovement(direction); return; }
    const st = stockMovementStates[direction];
    for (const row of (r && r.rows) || []) {
      const t = (st.rows || []).find(x => x.id === row.id);
      if (t) Object.assign(t, { challan_no: row.challan_no, notes: row.notes, user_notes: row.user_notes });
    }
    notify(field === 'challan_no' ? 'Challan No. saved' : 'Notes saved');
  } catch (e) {
    notify('Error: ' + e.message);
    loadStockMovement(direction);   // put the saved value back
  }
}
// An "edited Challan No. / Notes" line in a History or the Activity Log opens
// that entry in Stock In / Stock Out (all dates), flashed, with a bar back.
let txEditAuditRows = {};
function openTxEditInReport(auditId, invItemId) {
  const a = txEditAuditRows[auditId];
  const m = a && a.metadata;
  if (!m || !Array.isArray(m.tx_ids) || !m.tx_ids.length) return;
  const dir = m.direction === 'in' ? 'in' : 'out';
  if (!hasPerm(dir === 'in' ? 'rpt_stock_in' : 'rpt_stock_out', 'view')) { notify(`The Stock ${dir === 'in' ? 'In' : 'Out'} report is not available for your role.`); return; }
  const prevMode = mode;
  closeModal();
  setMode('reports');
  ssClearReturn();
  const st = stockMovementStates[dir];
  ssReturn = {
    direction: dir, barId: `sm-${dir}-return`, pane: `stock-${dir}`,
    restore: { period: st.period, from: st.from, to: st.to, paperType: st.paperType,
               size: st.size, gsm: st.gsm, challan: st.challan, jobCard: st.jobCard, viewMode: st.viewMode },
    label: `the edited entry${m.tx_created_at ? ' of ' + fmtDMY(localDateISO(new Date(m.tx_created_at))) : ''}`,
    rangeText: `all stock-${dir === 'in' ? 'ins' : 'outs'}`,
    scrollY: 0, prevMode,
    backLabel: invItemId ? 'Paper History' : 'Activity Log',
    historyItemId: invItemId || null, fromActivity: !invItemId,
  };
  Object.assign(st, { period: 'all', from: '', to: '', paperType: '', size: '', gsm: '', challan: '', jobCard: '', viewMode: 'list' });
  openReportsGroup('stocks-group', `stock-${dir}`);
  renderSsReturnBars();
  pageScrollTo(0);
  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    const els = m.tx_ids.map(id => document.querySelector(`tr[data-sm-row="${dir}-${id}"]`)).filter(Boolean);
    if (els.length || tries > 40) {
      clearInterval(timer);
      if (!els.length) { notify('That entry is no longer in the report (it may have been reversed).'); return; }
      els.forEach(el => { const prev = el.style.background; el.style.transition = 'background 0.3s'; el.style.background = '#fde68a'; setTimeout(() => { el.style.background = prev; }, 2200); });
      els[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, 150);
}

// Re-fetch whichever Stock In / Stock Out pane is on screen, so a Reverse
// clicked on the report itself makes the row disappear immediately (the
// endpoint hides reversed pairs). No-op when the panes aren't visible.
function refreshVisibleStockMovement() {
  for (const d of ['in', 'out', 'ret']) {
    const pane = document.getElementById('rt-stock-' + d);
    if (pane && pane.offsetParent !== null) loadStockMovement(d);
  }
  const oc = document.getElementById('rt-offcut-consumption');
  if (oc && oc.offsetParent !== null) loadOffcutConsumption();
}

// Reverse a wrong stock-in entry. Confirms, hits the server, then reloads
// inventory (balance changed) and re-renders the History modal in place.
// An offcut item removed by its reverse (first entry undone, nothing left - owner, 2026-11-26): its History closes.
function invItemGoneAfterReverse(itemId) {
  if (!itemId || inventoryAll.some(i => i.id === itemId && !i.removed_at)) return false;
  if (document.getElementById('ledger-content')) closeModal();
  return true;
}
async function reverseStockTx(txId, itemId) {
  const ok = await confirmDialog({
    title: 'Reverse this entry?',
    message: 'A "correction" entry will be added that cancels it out. The original row stays for the audit trail but shows struck-through. If the row is a job-consumed stock-OUT and that job is still at CTP, the job also flips back to Pending Stock.',
    confirmText: 'Reverse',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const result = await api('POST', `/api/inventory/transactions/${txId}/reverse`);
    // Server-side reversal succeeded — everything below is UI refresh.
    // Wrap it separately so a display hiccup can't masquerade as a failed
    // reversal ("Reverse failed: Cannot set properties of null" used to
    // appear when loadJobs()'s re-render tore down the open History modal
    // before we tried to repaint it).
    try {
      await loadInventory();           // current_balance changed
      // Job state might have flipped — refresh jobs so the Pending Stock
      // queue picks it up and the badge updates.
      if (result && (result.job_reverted || result.job_partial || result.over_issue_reopened)) await loadJobs();
      // An accepted offcut / return reversed waits in the Offcut queue again (owner, 2026-12-11).
      if (result && (result.queue_back || result.queue_off)) await loadOffcutQueue();
      // Re-render the History modal only if it survived the re-render.
      if (invItemGoneAfterReverse(itemId)) result._itemGone = true;
      else if (document.getElementById('ledger-content') && itemId) await renderInvHistory(itemId);
      refreshVisibleStockMovement();
    } catch (uiErr) {
      console.error('Post-reverse UI refresh failed (reversal itself succeeded):', uiErr);
    }
    // One of several issues undone: the job stays issued, only these sheets are owed again.
    const part = result && result.job_partial;
    const oiBack = result && result.over_issue_reopened;   // an Add to Offcut credit reversed (owner, 2026-11-26)
    notify(oiBack ? (oiBack.sheets > 0 ? `Entry reversed · Job E-${oiBack.job_id} is over-issued again (${+(+oiBack.packets).toFixed(2)} ${oiBack.unit || 'packets'}) - waiting for a decision` : `Entry reversed · Job E-${oiBack.job_id} updated`)
      : result && result.job_reverted ? 'Entry reversed · job flipped back to Pending Stock'
      : part ? `Entry reversed · the job stays issued - ${(+part.sheets || 0).toLocaleString()} sheets of its ${part.paper || (part.secondary ? '2nd' : 'main')} paper are owed again`
      : 'Entry reversed');
    if (result && result._itemGone) notify('Entry reversed · the offcut is removed - its first entry was reversed and nothing is left in it');
  } catch (e) {
    notify('Reverse failed: ' + e.message);
  }
  showSaving(false);
}

// ── Edit paper on a stock-out (owner, 2026-11-20) ──
// The wrong paper was picked: the old row is reversed (stock back) and the same sheets go out of the right paper on
// the same date, same job and challan. The job's issued list and card paper follow; the job stays issued.
const EDIT_PAPER_TX_REASONS = new Set(['job-consumed', 'manual-job-card', 'job-card', 'sold', 'damaged', 'sample', 'proofing']);
const EDIT_PAPER_BTN_STYLE = 'background:var(--bf-normal);border-color:var(--bf-normal-border);color:var(--bf-normal-text);font-weight:600;padding:3px 8px;font-size:11px;white-space:nowrap;';
function canEditPaperTx(t) {
  if (!t || t.reverses_tx_id || t.has_been_reversed || !(+t.change < 0) || !EDIT_PAPER_TX_REASONS.has(t.reason)) return false;
  return isSuperAdmin() || hasPerm('inv_btn_edit_paper');
}
function editPaperBtnHtml(t, ids, itemId) {
  if (!canEditPaperTx(t) || !itemId) return '';
  const list = (ids && ids.length ? ids : [t.id]).join(',');
  return `<button class="btn btn-sm" data-acc="inv_btn_edit_paper" style="${EDIT_PAPER_BTN_STYLE}" onclick="event.stopPropagation(); editTxPaper([${list}], ${itemId}, ${Math.abs(+t.change || 0)}, ${t.job_id || 'null'}, '${esc(String(t.created_at || ''))}', ${t.reason === 'job-consumed' && t.job_id ? 'true' : 'false'})" title="Wrong paper or wrong job? Move this stock-out to the right paper / job - same date; the job card follows">Edit paper</button>`;
}
function editPaperLabel(it) {
  return [it.paper_type, it.size, it.gsm ? it.gsm + 'gsm' : ''].filter(Boolean).join(' ') + (it.is_offcut ? ' (offcut)' : '') + (it.brand ? ' · ' + it.brand : '');
}
function editPaperFilter() {
  const q = String((document.getElementById('dlg-paper-q') || {}).value || '').toLowerCase().split(/\s+/).filter(Boolean);
  const sel = document.getElementById('dlg-paper');
  if (!sel) return;
  for (const o of sel.options) o.hidden = !q.every(w => o.dataset.s.includes(w));
  if (sel.selectedIndex >= 0 && sel.options[sel.selectedIndex].hidden) sel.selectedIndex = -1;
}
async function editTxPaper(txIds, itemId, sheets, jobId, when, canMove) {
  const from = (inventoryAll || []).find(x => x.id === itemId);
  if (!from) { notify('Open this paper again - the inventory list is still loading'); return; }
  canMove = !!(canMove && jobId);
  const fmtP = (it, sh) => { const v = Math.round(sh / packetSize(it.paper_type) * 100) / 100; return `${v} ${packetUnitLabel(it.paper_type).toLowerCase()}`; };
  const choices = (inventoryAll || []).filter(x => x && !x.deleted_at && x.id !== itemId)
    .sort((a, b) => (+(!!a.is_offcut !== !!from.is_offcut) - +(!!b.is_offcut !== !!from.is_offcut)) || editPaperLabel(a).localeCompare(editPaperLabel(b), undefined, { numeric: true }));
  const opts = choices.map(x => `<option value="${x.id}" data-s="${esc(editPaperLabel(x).toLowerCase() + (x.is_offcut ? ' offcut' : ''))}">${esc(editPaperLabel(x))} — ${esc(fmtP(x, +x.current_balance || 0))}</option>`).join('');
  // Job (owner, 2026-11-24): the issue was written to the wrong job - move it to the right one (the paper can stay).
  const jobList = canMove ? [...(jobs || [])].filter(j => j && !j.deleted_at && j.id !== jobId).sort((a, b) => b.id - a.id).slice(0, 3000) : [];
  const jobBox = canMove ? `<div style="display:flex;align-items:center;gap:8px;margin:2px 0 6px;">
      <label for="dlg-job" style="font-size:12.5px;font-weight:700;white-space:nowrap;">Job No.</label>
      <input id="dlg-job" class="dlg-input" type="text" list="dlg-job-dl" autocomplete="off" value="${jobId}" style="margin:0;flex:1;" placeholder="the right job, e.g. 1518" oninput="editPaperJobHint(${jobId})">
      <datalist id="dlg-job-dl">${jobList.map(j => `<option value="${j.id}">E-${j.id} · ${esc(j.name || '')}</option>`).join('')}</datalist>
    </div><div id="dlg-job-hint" style="text-align:left;font-size:11.5px;color:var(--text2);margin:-2px 0 6px;">Change it to move this issue to another job.</div>` : '';
  const body = `<div style="text-align:left;font-size:12.5px;margin:4px 0 6px;">Now: <b>${esc(editPaperLabel(from))}</b> · ${esc(fmtP(from, sheets))}${jobId ? ' · Job E-' + jobId : ''}</div>
    ${jobBox}
    <input id="dlg-paper-q" class="dlg-input" type="text" placeholder="Search paper, size, gsm, offcut ..." value="${esc([from.paper_type, from.gsm].filter(Boolean).join(' '))}" oninput="editPaperFilter()" onkeydown="if(event.key==='Escape'){dlgClose(null);}">
    <select id="dlg-paper" size="9" style="width:100%;margin-top:6px;font-size:12.5px;border:1px solid var(--border);border-radius:8px;padding:4px;" ondblclick="editPaperNext(${canMove}, ${jobId || 0})">${opts}</select>
    <div style="text-align:left;font-size:11.5px;color:var(--text2);margin-top:6px;">The wrong paper's issue is reversed (its stock comes back) and the same sheets go out of the paper you pick, on the same date${jobId ? ' - the job card\'s paper changes too and the job stays issued' : ''}.${canMove ? ' Moving it to another job: no paper picked = the same paper.' : ''}</div>`;
  const buttons = `<button class="btn" onclick="dlgClose(null)">Cancel</button>
    <button class="btn btn-primary" onclick="editPaperNext(${canMove}, ${jobId || 0})">Next</button>`;
  const pickP = _showDialog(_dialogTpl({ kind: 'prompt', icon: '&#9998;', iconBg: '#dbeafe', iconColor: '#1e40af', title: 'Edit paper of this stock-out', message: '', body, buttons }), 'prompt', '#dlg-paper-q');
  setTimeout(() => { editPaperFilter(); const sel = document.getElementById('dlg-paper'); if (sel) sel.selectedIndex = -1; }, 0);
  let pick = null;
  try { pick = JSON.parse((await pickP) || 'null'); } catch (e) { pick = null; }
  if (!pick) return;   // cancelled
  const newId = pick.paper ? parseInt(pick.paper, 10) : null;
  const to = newId ? (inventoryAll || []).find(x => x.id === newId) : null;
  if (newId && !to) return;
  if (to && (+to.current_balance || 0) < sheets) {
    await alertDialog({ title: 'Not enough stock', message: `${editPaperLabel(to)} has ${fmtP(to, +to.current_balance || 0)}; this entry needs ${fmtP(to, sheets)}. Stock it in first, then edit again.`, kind: 'warn' });
    return;
  }
  if (pick.job) return editTxMoveJob(txIds, itemId, sheets, jobId, when, pick.job, from, to, fmtP);   // true = moved
  const ok = await confirmDialog({ title: 'Move this stock-out?', confirmText: 'Move it',
    message: `${fmtP(from, sheets)}${jobId ? ' of Job E-' + jobId : ''}\nfrom: ${editPaperLabel(from)}\nto: ${editPaperLabel(to)}\n\nThe old entry is reversed (${fmtP(from, sheets)} back into ${editPaperLabel(from)}) and the same sheets go out of ${editPaperLabel(to)} on ${when ? fmtDMY(when) : 'the same date'}.${jobId ? ' The job card\'s paper changes too.' : ''}` });
  if (!ok) return;
  showSaving(true);
  let card = null, done = 0;
  try {
    for (const id of txIds) {
      const r = await api('POST', `/api/inventory/transactions/${id}/change-paper`, { item_id: newId });
      if (r && r.card) card = r.card;
      done++;
    }
    notify(`Paper changed to ${editPaperLabel(to)}${card ? ' · job card ' + card + ' paper changed' : ''}`);
  } catch (e) {
    notify((done ? `${done} of ${txIds.length} parts moved - ` : '') + 'Edit paper failed: ' + e.message);
  }
  try {
    await loadInventory();
    if (jobId) await loadJobs();
    if (document.getElementById('ledger-content')) await renderInvHistory(itemId);
    refreshVisibleStockMovement();
  } catch (uiErr) { console.error('Post-edit-paper UI refresh failed (the edit itself is saved):', uiErr); }
  showSaving(false);
  return done > 0;
}
// The job number typed in Edit paper -> the job it is.
function editPaperJobOf(raw) {
  const m = /^\s*E?-?\s*(\d+)/i.exec(String(raw || ''));
  return m ? parseInt(m[1], 10) : null;
}
function editPaperJobHint(curJob) {
  const el = document.getElementById('dlg-job-hint'); if (!el) return;
  const id = editPaperJobOf((document.getElementById('dlg-job') || {}).value);
  const j = id ? (jobs || []).find(x => x && x.id === id) : null;
  el.innerHTML = !id || id === curJob ? 'Change it to move this issue to another job.'
    : j ? `Move to <b>E-${j.id} · ${esc(j.name || '')}</b>` : `<span style="color:#b91c1c;">Job E-${id} is not in the app.</span>`;
}
function editPaperNext(canMove, curJob) {
  const v = (document.getElementById('dlg-paper') || {}).value || '';
  let job = null;
  if (canMove) {
    const raw = String((document.getElementById('dlg-job') || {}).value || '').trim();
    const id = editPaperJobOf(raw);
    if (raw && !id) { notify('Write the job number, e.g. 1518'); return; }
    if (id && id !== curJob) {
      if (!(jobs || []).some(x => x && x.id === id)) { notify(`Job E-${id} is not in the app`); return; }
      job = id;
    }
  }
  if (!v && !job) { notify('Pick the right paper in the list'); return; }
  dlgClose(JSON.stringify({ paper: v ? parseInt(v, 10) : null, job }));
}
// Move the issue to the right job (owner, 2026-11-24): the wrong job's issue is reversed (it goes back to Pending
// Stock) and the same packets are issued to the right job on the same date - not issued yet: its card's paper becomes
// this one with these packets; issued already: it goes on as its 2nd (or 3rd) paper.
async function editTxMoveJob(txIds, itemId, sheets, oldJob, when, newJob, from, to, fmtP) {
  const nj = (jobs || []).find(x => x && x.id === newJob);
  if (!nj) { notify(`Job E-${newJob} is not in the app`); return; }
  const paper = to || from;
  const pk = fmtP(paper, sheets);
  const np = nj.particulars || {};
  const issuedAlready = (Array.isArray(nj.issued_items) && nj.issued_items.length > 0) || nj.issuance_status === 'issued' || (nj.issuance_status === 'ctp' && !!nj.issued_at);
  const slot = !issuedAlready ? null : !(np.secondary_paper && np.secondary_paper.inventory_item_id) ? '2nd' : !(np.third_paper && np.third_paper.inventory_item_id) ? '3rd' : null;
  if (issuedAlready && !slot) { await alertDialog({ title: 'No place for it', message: `Job E-${newJob} is issued and already has a 2nd and a 3rd paper.`, kind: 'warn' }); return; }
  const newText = issuedAlready
    ? `Job E-${newJob} is issued already - this goes on it as its ${slot} paper (${pk}).`
    : `Job E-${newJob}: its card's paper becomes ${editPaperLabel(paper)} with ${pk}, and it is issued.`;
  const ok = await confirmDialog({ title: 'Move this issue to another job?', confirmText: 'Move it',
    message: `${pk} of ${editPaperLabel(paper)}${to ? ` (was ${editPaperLabel(from)})` : ''}\nfrom: Job E-${oldJob}\nto: Job E-${newJob} · ${nj.name || ''}\n\nJob E-${oldJob}: this issue is reversed - it goes back to Pending Stock.\n${newText}\nSame date (${when ? fmtDMY(when) : 'the same date'}) and challan.` });
  if (!ok) return;
  showSaving(true);
  let moved = false;
  try {
    const r = await api('POST', '/api/inventory/transactions/move-job', { tx_ids: txIds, job_id: newJob, item_id: to ? to.id : null });
    moved = true;
    notify(`Moved to Job E-${newJob}${r && r.slot ? ' as its ' + r.slot + ' paper' : ''} · Job E-${oldJob} back to Pending Stock`);
  } catch (e) {
    await alertDialog({ title: 'Not moved', message: e.message, kind: 'error' });
  }
  try {
    await loadInventory();
    await loadJobs();
    if (document.getElementById('ledger-content')) await renderInvHistory(itemId);
    refreshVisibleStockMovement();
  } catch (uiErr) { console.error('Post-move UI refresh failed (the move itself is saved):', uiErr); }
  showSaving(false);
  return moved;
}
// Edit paper from the job card too (owner, 2026-11-24): each paper issued to the job (1st / 2nd / 3rd) - the same
// window as in the Stock Out report (another paper and / or another job). The card is opened again afterwards, so
// a Save there can't put the old paper back.
function jobCardEditPaperBtns(j) {
  if (!j || !j.id || !(isSuperAdmin() || hasPerm('inv_btn_edit_paper'))) return '';
  const items = (Array.isArray(j.issued_items) ? j.issued_items : []).filter(x => x && x.tx_id);
  if (!items.length) return '';
  const srcs = [...new Set(items.map(x => x.source || 'primary'))];
  const lbl = { primary: '1st', secondary: '2nd', third: '3rd' };
  return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">${srcs.map(s => `<button type="button" class="btn btn-sm" data-acc="inv_btn_edit_paper" style="${EDIT_PAPER_BTN_STYLE}" onclick="event.stopPropagation(); jobCardEditPaper(${j.id}, '${s}')" title="Wrong paper or wrong job? Change the paper issued to this job, or move it to another job">Edit paper${srcs.length > 1 ? ' (' + (lbl[s] || s) + ')' : ''}</button>`).join('')}</div>`;
}
async function jobCardEditPaper(jobId, source) {
  const j = (jobs || []).find(x => x && x.id === jobId); if (!j) return;
  const list = (Array.isArray(j.issued_items) ? j.issued_items : []).filter(x => x && x.tx_id && (x.source || 'primary') === source);
  if (!list.length) { notify('Nothing of this paper is issued to the job'); return; }
  const anchor = [...list].sort((a, b) => (+b.sheets || 0) - (+a.sheets || 0))[0];
  const sheets = list.reduce((a, x) => a + (+x.sheets || 0), 0);
  const done = await editTxPaper(list.map(x => Number(x.tx_id)), Number(anchor.item_id), sheets, jobId, j.issued_at || '', true);
  if (done) { closeModal(); if ((jobs || []).some(x => x && x.id === jobId)) openEdit(jobId); }
}

// Reverse every source-brand row belonging to one combined split issue.
async function reverseStockTxGroup(txIds, itemId) {
  if (!Array.isArray(txIds) || txIds.length <= 1) return reverseStockTx(txIds && txIds[0], itemId);
  const ok = await confirmDialog({
    title: 'Reverse this combined entry?',
    message: `This issuance used ${txIds.length} brands. All parts will be refunded together and remain visible in the audit trail.`,
    confirmText: 'Reverse All',
  });
  if (!ok) return;
  showSaving(true);
  try {
    let jobReverted = false, owedAgain = 0;
    for (const txId of txIds) {
      const result = await api('POST', `/api/inventory/transactions/${txId}/reverse`);
      if (result && result.job_reverted) jobReverted = true;
      if (result && result.job_partial) owedAgain += +result.job_partial.sheets || 0;
    }
    await loadInventory();
    if (jobReverted || owedAgain) await loadJobs();
    if (invItemGoneAfterReverse(itemId)) notify('The offcut is removed - its first entry was reversed and nothing is left in it');
    else if (document.getElementById('ledger-content') && itemId) await renderInvHistory(itemId);
    refreshVisibleStockMovement();
    // The last part of a split that was the job's ONLY issue sends it to
    // Pending Stock; parts of one issue among others leave the job issued.
    notify(jobReverted ? 'Combined entry reversed · job moved to Pending Stock'
      : owedAgain ? `Combined entry reversed · the job stays issued - ${owedAgain.toLocaleString()} sheets are owed again`
      : 'Combined entry reversed');
  } catch (e) {
    notify('Reverse failed: ' + e.message);
  }
  showSaving(false);
}

// ── Paper batches & stickers (owner, 2026-11-03; as the employee app's store) ──
// The stock already in a paper (one brand) is its 1st batch; each Stock In opens
// the next. Stock is used oldest batch first, so the server works out what is left
// in each (GET /api/inventory/:id/batches). A 4 x 3 in sticker per pallet: batch
// no., received date, paper, supplier, brand, DC #, the packets (reams) on the
// pallet and which pallet of how many.
function ordinalN(n) { const v = n % 100, sx = ['th', 'st', 'nd', 'rd']; return n + (sx[(v - 20) % 10] || sx[v] || sx[0]); }
// As written on a sticker: the batch's number and the year it came in, 02-2026.
// NN-MM-YY (owner, 2026-11-11): 01-11-26 = the 1st batch, received November 2026.
function invBatchNo(n, at) {
  const d = localDateISO(at ? new Date(at) : new Date());
  return String(n).padStart(2, '0') + '-' + d.slice(5, 7) + '-' + d.slice(2, 4);
}
// A batch with no Stock In of its own (an item's stock from before batches were kept) is dated the day batches began -
// its number never moves with the month (owner, 2026-11-30; it was worked out from today).
const BATCH_ERA_START = '2026-11-03T12:00:00';
function invBatchShown(b, at) { return (b && (b.label || b.batch_label)) || invBatchNo(b.n != null ? b.n : b.batch, at || b.first_at || b.created_at); }
function invQtyHtml(sheets, it) {
  const ps = packetSize(it.paper_type || ''), u = packetUnitLabel(it.paper_type || '').toLowerCase();
  const p = sheets / ps;
  return `<b>${(Number.isInteger(p) ? p : +p.toFixed(2)).toLocaleString()}</b> ${u}<div style="font-size:11px;color:var(--text2);">${Math.round(sheets).toLocaleString()} sheets</div>`;
}
async function openInvBatches(id) {
  const it = inventoryAll.find(x => x.id === id); if (!it) return;
  let list;
  try { list = (await api('GET', `/api/inventory/${id}/batches`)).batches || []; }
  catch (e) { notify('Could not load the batches: ' + e.message); return; }
  const label = `${it.paper_type}${it.size ? ' · ' + it.size : ''}${it.gsm ? ' · ' + it.gsm + 'gsm' : ''}${it.brand ? ' · ' + it.brand : ''}`;
  const td = 'padding:7px 9px;border-bottom:1px solid var(--border);vertical-align:top;';
  const th = 'padding:7px 9px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;background:var(--bg2);';
  const rows = list.length ? list.map(b => `<tr>
      <td style="${td}white-space:nowrap;"><b style="font-size:14px;">${esc(invBatchShown(b))}</b><div style="font-size:11px;color:var(--text2);">${ordinalN(b.n)} batch${b.n === 1 && !b.tx_id ? ' · the stock already in the store' : ''}</div></td>
      <td style="${td}white-space:nowrap;">${b.first_at ? esc(fmtDMY(b.first_at)) : '—'}</td>
      <td style="${td}white-space:nowrap;text-align:right;">${b.received != null ? invQtyHtml(b.received, it) : '—'}</td>
      <td style="${td}white-space:nowrap;text-align:right;color:#993C1D;">${b.received != null ? invQtyHtml(Math.max(0, b.received - b.left), it) : '—'}</td>
      <td style="${td}white-space:nowrap;text-align:right;${b.left > 0 ? 'color:#166534;' : 'color:var(--text3);'}">${b.left > 0 ? invQtyHtml(b.left, it) : 'used up'}</td>
      <td style="${td}white-space:nowrap;">${seeBtn('inv_btn_print_sticker') && (b.received != null || b.left > 0) ? `<button class="btn btn-sm" data-acc="inv_btn_print_sticker" onclick="openInvSticker(${it.id}, ${b.n})" title="Print the stickers for this batch">Sticker</button>` : ''}</td>
    </tr>`).join('')
    : `<tr><td colspan="6" style="padding:18px;text-align:center;color:var(--text2);">No stock yet. The first Stock In will be the 1st batch.</td></tr>`;
  openModal(`<div class="modal" style="max-width:900px;" onclick="event.stopPropagation()">
    <h2>Batches</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:10px;"><b style="color:var(--text)">${esc(label)}</b> · on hand <b>${(+((it.current_balance || 0) / packetSize(it.paper_type || '')).toFixed(2)).toLocaleString()}</b> ${packetUnitLabel(it.paper_type || '').toLowerCase()} (${(it.current_balance || 0).toLocaleString()} sheets)</div>
    <div class="report-scroll-wrap"><table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr><th style="${th}">Batch No.</th><th style="${th}">Received on</th><th style="${th}text-align:right;">Received</th><th style="${th}text-align:right;">Used</th><th style="${th}text-align:right;">Left</th><th style="${th}"></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
}

const _ist = { itemId: 0, n: 1, txId: 0, po: '', inv: '', label: '', autoBatch: '', ref: 0, rows: [] };
const istVal = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
async function openInvSticker(itemId, n, tx) {
  // itemId 0: no Stock In and no paper - every detail typed by hand (owner, 2026-11-04).
  const manual = !itemId;
  const it = manual ? null : inventoryAll.find(x => x.id === itemId);
  if (!manual && !it) return;
  let b;
  if (manual) {
    b = { n: 0, tx_id: 0, received: null, left: 0, first_at: null, challan_no: '', batch_label: '' };
  } else if (tx) {
    // One Stock In: its own amount and numbers. An entry from before batches were kept is in the 1st.
    b = { n: n || 1, tx_id: tx.batch ? tx.id : 0, received: Math.abs(+tx.change || 0), left: 0, first_at: tx.created_at,
          challan_no: tx.challan_no || '', po_no: tx.po_no || '', invoice_no: tx.invoice_no || '', batch_label: tx.batch_label || '' };
  } else {
    try { b = ((await api('GET', `/api/inventory/${itemId}/batches`)).batches || []).find(x => x.n === n); }
    catch (e) { notify('Could not load the batch: ' + e.message); return; }
    if (!b) { notify('That batch is not there any more.'); return; }
  }
  const ps = packetSize(it ? it.paper_type || '' : '');
  const units = it ? packetUnitLabel(it.paper_type || '').toLowerCase() : 'packets';   // packets / reams
  const sheets = Math.round(b.received != null && b.received > 0 ? b.received : b.left) || 0;
  const total = +(sheets / ps).toFixed(2);
  // The whole Stock In on one pallet; split it into the real pallets with "+ Another quantity".
  const rows = [{ q: total > 0 ? String(total) : '', n: '1' }];
  const date = b.first_at ? localDateISO(new Date(b.first_at)) : localDateISO();
  Object.assign(_ist, { itemId, n, txId: b.tx_id || 0, label: b.batch_label || '', po: b.po_no || '', inv: b.invoice_no || '', ref: total, units, rows, autoBatch: manual ? '' : invBatchNo(n, b.first_at || BATCH_ERA_START) });
  const desc = it ? `${it.paper_type || ''}${it.size ? ' ' + it.size : ''}${it.gsm ? ' ' + it.gsm + ' gsm' : ''}`.trim() : '';
  openModal(`<div class="modal" style="max-width:900px;" onclick="event.stopPropagation()">
    <h2>Print Sticker</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:12px;">${manual ? 'Type every detail by hand - nothing is saved to stock.' : `<b style="color:var(--text)">${esc(desc)}</b>${it.brand ? ' · ' + esc(it.brand) : ''} · <b>${ordinalN(n)} batch</b>`}</div>
    <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start;">
      <div style="flex:1 1 360px;min-width:0;">
        <div class="form-row">
          <div class="form-group"><label class="form-label">Batch No.</label><input type="text" id="ist-batch" value="${esc(_ist.label || _ist.autoBatch)}" oninput="istRefresh()"></div>
          <div class="form-group"><label class="form-label">Received on</label><input type="date" id="ist-date" value="${date}" onchange="istDateChanged()"></div>
        </div>
        <div class="form-group"><label class="form-label">Description</label><input type="text" id="ist-desc" value="${esc(desc)}" oninput="istRefresh()"></div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Supplier</label><input type="text" id="ist-supplier" value="${esc((it && it.supplier) || '')}" oninput="istRefresh()"></div>
          <div class="form-group"><label class="form-label">Brand</label><input type="text" id="ist-brand" value="${esc((it && it.brand) || '')}" oninput="istRefresh()"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">LC / PO No.</label><input type="text" id="ist-po" value="${esc(b.po_no || '')}" oninput="istRefresh()"></div>
          <div class="form-group"><label class="form-label">Invoice No.</label><input type="text" id="ist-inv" value="${esc(b.invoice_no || '')}" oninput="istRefresh()"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Each sticker is a</label><input type="text" id="ist-per" value="Pallet" oninput="istRefresh()"></div>
          ${manual ? `<div class="form-group"><label class="form-label">Counted in</label><select id="ist-units" onchange="istSetUnits(this.value)"><option value="packets">Packets</option><option value="reams">Reams</option><option value="sheets">Sheets</option></select></div>` : ''}
        </div>
        <div class="form-group"><label class="form-label" id="ist-qlabel">${esc(units[0].toUpperCase() + units.slice(1))} on each pallet × how many pallets</label>
          <div id="ist-rows" style="display:flex;flex-direction:column;gap:6px;"></div>
          <button type="button" class="btn btn-sm" style="margin-top:6px;" onclick="istAddRow()">+ Another quantity</button>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Print from no.</label><input type="number" id="ist-from" min="1" placeholder="1" oninput="istRefresh()"></div>
          <div class="form-group"><label class="form-label">to no.</label><input type="number" id="ist-to" min="1" placeholder="last" oninput="istRefresh()"></div>
        </div>
        <div id="ist-hint" style="font-size:12px;color:var(--text2);"></div>
      </div>
      <div style="flex:0 0 auto;">
        <div style="font-size:11px;color:var(--text2);margin-bottom:4px;">Preview (the first sticker)</div>
        <iframe id="ist-preview" style="width:388px;height:292px;border:1px solid var(--border);background:#fff;" title="Sticker preview"></iframe>
      </div>
    </div>
    <div class="modal-actions" style="position:sticky;bottom:-1px;background:var(--bg);padding-top:10px;z-index:1;">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="printInvSticker()">Print</button>
    </div>
  </div>`);
  istRenderRows();
  istRefresh();
}
// Every Stock In row (report, History) has a Sticker button; it finds its row here.
let _invHistRows = [];
function invStickerTxOk(t) {
  return !!(t && t.item_id && !invIsOffcutItem(t.item_id) && (+t.change || 0) > 0 && !t.reverses_tx_id && (t.reason === 'delivery' || t.reason === 'import-received'));
}
function invStickerBtnHtml(t) {
  if (!invStickerTxOk(t) || !seeBtn('inv_btn_print_sticker')) return '';
  return `<button class="btn btn-sm" data-acc="inv_btn_print_sticker" style="padding:3px 8px;font-size:11px;" onclick="event.stopPropagation(); openInvStickerTx(${t.id})" title="Print the stickers for this Stock In">Sticker</button>`;
}
function openInvStickerTx(txId) {
  const pools = [_invHistRows, (stockMovementStates.in || {}).rows || [], (stockMovementStates.out || {}).rows || []];
  for (const pool of pools) {
    const t = pool.find(x => x.id === txId);
    if (t) return openInvSticker(t.item_id, t.batch || 1, t);
  }
  notify('That Stock In is not loaded any more - reopen the report.');
}
// Changing the date moves the year in a batch number nobody has typed over.
function istSetUnits(v) { _ist.units = v || 'packets'; istRenderRows(); istRefresh(); }
function istDateChanged() {
  const el = document.getElementById('ist-batch');
  if (el && _ist.n && el.value.trim() === _ist.autoBatch) {
    _ist.autoBatch = invBatchNo(_ist.n, (istVal('ist-date') || localDateISO()) + 'T12:00:00');
    el.value = _ist.autoBatch;
  }
  istRefresh();
}
function istRenderRows() {
  const el = document.getElementById('ist-rows'); if (!el) return;
  el.innerHTML = _ist.rows.map((r, i) => `<div style="display:flex;gap:6px;align-items:center;">
    <input type="number" min="0" step="any" placeholder="${esc((_ist.units || 'packets')[0].toUpperCase() + (_ist.units || 'packets').slice(1))} on each" value="${esc(r.q)}" oninput="istRow(${i}, 'q', this.value)" style="flex:1;min-width:0;">
    <span style="color:var(--text2);">×</span>
    <input type="number" min="1" step="1" placeholder="How many" value="${esc(r.n)}" oninput="istRow(${i}, 'n', this.value)" style="max-width:110px;">
    ${_ist.rows.length > 1 ? `<button type="button" class="btn btn-sm" title="Remove this line" onclick="istRemoveRow(${i})">&#10005;</button>` : ''}
  </div>`).join('');
}
function istRow(i, k, v) { _ist.rows[i][k] = v; istRefresh(); }
function istAddRow() { _ist.rows.push({ q: '', n: '1' }); istRenderRows(); istRefresh(); }
function istRemoveRow(i) { _ist.rows.splice(i, 1); istRenderRows(); istRefresh(); }
// The stickers the window describes: one per pallet, numbered on from line to line,
// then cut to the range. strict (printing): a half-filled line is an error.
function istPlan(strict) {
  const rows = _ist.rows.map(r => ({ q: parseFloat(r.q), n: parseInt(r.n, 10) }));
  const ok = rows.filter(r => r.q > 0 && r.n >= 1);
  if (strict && ok.length !== rows.length) return { error: `Every line needs the ${_ist.units || 'packets'} on each and how many (at least 1), or remove it.` };
  const all = [];
  let no = 0;
  ok.forEach(r => { for (let k = 0; k < r.n; k++) { no++; all.push({ no, qty: r.q }); } });
  const total = all.length;
  if (!total) return { error: `Enter the ${_ist.units || 'packets'} on each and how many.` };
  if (total > 500) return { error: `That is ${total} stickers; the most at a time is 500.` };
  let from = parseInt(istVal('ist-from'), 10), to = parseInt(istVal('ist-to'), 10);
  if (!(from >= 1)) from = 1;
  if (!(to >= 1)) to = total;
  if (from > to || to > total) return { error: `The range has to sit within 1 to ${total}, with From no more than To.` };
  return { stickers: all.filter(x => x.no >= from && x.no <= to), total, from, to, sum: ok.reduce((t, r) => t + r.q * r.n, 0) };
}
function istData(stickers, total) {
  return { batchNo: istVal('ist-batch'), date: (istVal('ist-date') || '').split('-').reverse().join('-'), desc: istVal('ist-desc'),
    supplier: istVal('ist-supplier'), brand: istVal('ist-brand'), po: istVal('ist-po'), inv: istVal('ist-inv'),
    per: istVal('ist-per'), units: _ist.units || 'packets', stickers, total };
}
function istRefresh() {
  const per = (istVal('ist-per') || 'pallet').toLowerCase(), u = _ist.units || 'packets';
  const ql = document.getElementById('ist-qlabel'); if (ql) ql.textContent = `${u[0].toUpperCase() + u.slice(1)} on each ${per} × how many ${per}s`;
  const hint = document.getElementById('ist-hint'), prev = document.getElementById('ist-preview');
  if (!hint || !prev) return;
  const plan = istPlan(false);
  if (plan.error) { hint.style.color = 'var(--text2)'; hint.textContent = plan.error; prev.srcdoc = ''; return; }
  const off = _ist.ref > 0 && Math.abs(plan.sum - _ist.ref) > 0.005;
  hint.style.color = off ? '#B45309' : 'var(--text2)';
  hint.textContent = `${plan.stickers.length} sticker${plan.stickers.length === 1 ? '' : 's'}`
    + (plan.stickers.length !== plan.total ? ` (nos. ${plan.from} to ${plan.to} of ${plan.total})` : '')
    + `. They add up to ${(+plan.sum.toFixed(2)).toLocaleString()} ${u}`
    + (_ist.ref > 0 ? (off ? `; this Stock In is ${_ist.ref.toLocaleString()} ${u}, so they do not match.` : ', the same as this Stock In.') : '.');
  prev.srcdoc = invStickerDocHtml(istData([plan.stickers[0]], plan.total));
}
async function printInvSticker() {
  if (!istVal('ist-date')) { await alertDialog({ title: 'Date required', message: 'Choose the day the stock was received.', kind: 'warn' }); return; }
  if (!istVal('ist-desc')) { await alertDialog({ title: 'Description required', message: 'Type what the sticker is for.', kind: 'warn' }); return; }
  const plan = istPlan(true);
  if (plan.error) { await alertDialog({ title: 'Check the stickers', message: plan.error, kind: 'warn' }); return; }
  const n = plan.stickers.length;
  if (n > 50 && !await confirmDialog({ title: `Print ${n} stickers?`, message: `That is ${n} labels, one page each.`, confirmText: 'Print' })) return;
  const html = invStickerDocHtml(istData(plan.stickers, plan.total));
  // A typed-over Batch No., the LC / PO No. and the Invoice No. stay with the Stock In, so a reprint has them.
  const bn = istVal('ist-batch');
  const label = bn && bn !== _ist.autoBatch ? bn : '';
  const po = istVal('ist-po'), inv = istVal('ist-inv');
  if (_ist.txId && (label !== _ist.label || po !== _ist.po || inv !== _ist.inv)) {
    try { await api('PUT', `/api/inventory/transactions/${_ist.txId}/sticker`, { batch_label: label, po_no: po, invoice_no: inv }); }
    catch (e) { console.error('Sticker numbers not kept (printing anyway):', e); }
  }
  closeModal();
  invPrintStickerDoc(html);
}
// Printed from a hidden frame, so no pop-up is needed; 4 x 3 in, one sticker a page.
function invPrintStickerDoc(html) {
  const old = document.getElementById('inv-sticker-frame'); if (old) old.remove();
  const fr = document.createElement('iframe');
  fr.id = 'inv-sticker-frame';
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(fr);
  const d = fr.contentWindow.document;
  d.open(); d.write(html); d.close();
  const go = () => {
    try { if (fr.contentWindow.fitAll) fr.contentWindow.fitAll(); fr.contentWindow.focus(); fr.contentWindow.print(); }
    catch (e) { alertDialog({ title: 'Could not print', message: 'The sticker could not be sent to the printer: ' + e.message, kind: 'warn' }); }
  };
  const img = d.querySelector('img');
  if (img && !img.complete) img.onload = img.onerror = () => setTimeout(go, 100);
  else setTimeout(go, 200);
}
function invStickerDocHtml(d) {
  const icon = {
    batch: '<path d="M4 7h16v13H4zM8 7V4h8v3M9 12h6"/>',
    desc: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/>',
    supplier: '<path d="M2 6h12v10H2zM14 9h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    brand: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
    po: '<path d="M6 3h12v18H6z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    dc: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    inv: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M8 8h8M8 12h8"/>',
    qty: '<path d="M3 8l9-5 9 5v9l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v9"/>',
    cas: '<rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/><rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/>',
  };
  const ic = k => '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="#111" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">' + icon[k] + '</svg>';
  const cell = (k, label, value, cls) => '<div class="cell ' + (cls || '') + '"><div class="l">' + ic(k) + '<span>' + label + '</span></div><div class="v">' + value + '</div></div>';
  const per = esc((d.per || 'pallet').toUpperCase());
  const one = s => '<div class="sticker">'
    + '<div class="head"><div class="logo"><img src="' + location.origin + '/logo-urdu.png" alt=""></div>'
    + '<div class="batch"><span class="bl">' + ic('batch') + 'BATCH NO.</span><b class="fit0">' + esc(d.batchNo) + '</b></div>'
    + '<div class="date"><small>RECEIVED ON</small><b>' + esc(d.date) + '</b></div></div>'
    + '<div class="line desc">' + cell('desc', 'DESCRIPTION', '<span class="clamp">' + esc(d.desc) + '</span>', 'desc') + '</div>'
    + '<div class="line">' + cell('supplier', 'SUPPLIER', '<span class="fit2">' + esc(d.supplier) + '</span>') + cell('brand', 'BRAND', '<span class="fit2">' + esc(d.brand) + '</span>') + '</div>'
    + '<div class="line">' + cell('po', 'LC / PO NO.', '<span class="fit2">' + esc(d.po) + '</span>') + cell('inv', 'INVOICE NO.', '<span class="fit2">' + esc(d.inv) + '</span>') + '</div>'
    + '<div class="line">' + cell('qty', 'QUANTITY / ' + per, '<span class="fit1">' + (+(+s.qty).toFixed(2)).toLocaleString() + '<i>' + esc(d.units || 'packets') + '</i></span>', 'qty') + cell('cas', per + ' #', '<span class="fit1">' + s.no + ' OF ' + d.total + '</span>') + '</div>'
    + '</div>';
  const css = `
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;background:#fff;color:#000;font-family:Arial,Helvetica,sans-serif}
    .sticker{width:4in;height:2.88in;background:#fff;border:2px solid #000;display:flex;flex-direction:column;overflow:hidden;break-after:page;page-break-after:always}
    .sticker:last-child{break-after:auto;page-break-after:auto}
    .head{height:0.64in;display:flex;align-items:stretch;border-bottom:2px solid #000;flex:none}
    .logo{width:1.2in;display:flex;align-items:center;justify-content:center;padding:0 6px;border-right:2px solid #000}
    .logo img{width:100%;height:auto;max-height:0.54in;object-fit:contain}
    .batch{flex:1;min-width:0;padding:4px 8px 2px;display:flex;flex-direction:column;justify-content:center}
    .bl{display:flex;align-items:center;gap:4px;font-size:9px;font-weight:700;letter-spacing:.04em;line-height:1.1}
    .batch b{display:block;font-size:27px;font-weight:900;letter-spacing:.3px;line-height:1.1;white-space:nowrap}
    .date{border-left:2px solid #000;padding:0 8px;display:flex;flex-direction:column;justify-content:center;align-items:center;background:#111;color:#fff;min-width:1.22in;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .date small{font-size:8.5px;letter-spacing:.1em}
    .date b{font-size:19px;font-weight:900;margin-top:1px;white-space:nowrap}
    .line{flex:1;display:flex;border-bottom:1.5px solid #000;min-height:0}
    .line:last-child{border-bottom:none}
    .line.desc{flex:1.3}
    .cell{flex:1;min-width:0;padding:3px 8px 2px;border-right:1.5px solid #000;display:flex;flex-direction:column;justify-content:space-between}
    .cell:last-child{border-right:none}
    .l{display:flex;align-items:center;gap:4px;font-size:9px;font-weight:700;letter-spacing:.04em;line-height:1;flex:none;white-space:nowrap}
    .ic{width:11px;height:11px;flex:none}
    .v{font-size:18px;font-weight:800;line-height:1.05;overflow:hidden;white-space:nowrap;flex:1;min-height:0;display:flex;align-items:flex-end}
    .v .fit1{display:inline-block;white-space:nowrap}
    .v .fit2{display:block;width:100%;white-space:normal;overflow-wrap:anywhere}
    .cell.desc .v{white-space:normal;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;flex:1;min-height:0;font-size:16px}
    .cell.desc .clamp{display:block;overflow:hidden;font-size:17px;line-height:1.16;padding-bottom:1px;word-break:break-word}
    .cell.qty .v{font-size:30px;font-weight:900}
    .cell.qty .v i{font-style:normal;font-size:.5em;font-weight:700;margin-left:5px}
    @page{size:4in 3in;margin:0}
  `;
  // Long text shrinks to fit its box instead of being cut off.
  const script = `
    function fitWidth(el,box,min){el.style.fontSize='';var size=parseFloat(getComputedStyle(el).fontSize);while(el.scrollWidth>box.clientWidth+0.5&&size>min){size-=0.5;el.style.fontSize=size+'px';}}
    function fitWrap(el,box,min){el.style.fontSize='';var size=parseFloat(getComputedStyle(el).fontSize);while((el.scrollHeight>box.clientHeight+0.5||el.scrollWidth>box.clientWidth+0.5)&&size>min){size-=0.5;el.style.fontSize=size+'px';}}
    function fitDesc(clamp){var v=clamp.parentElement;clamp.style.fontSize='';var size=parseFloat(getComputedStyle(clamp).fontSize);var room=v.clientHeight-3;while((clamp.scrollHeight>room+0.5||clamp.scrollHeight>size*1.16*3+2)&&size>9){size-=0.5;clamp.style.fontSize=size+'px';}}
    function fitAll(){document.querySelectorAll('.sticker').forEach(function(s){
      s.querySelectorAll('.fit0').forEach(function(el){fitWidth(el,el.parentElement,12);});
      s.querySelectorAll('.fit1').forEach(function(el){fitWidth(el,el.parentElement,8);});
      s.querySelectorAll('.fit2').forEach(function(el){fitWrap(el,el.parentElement,9);});
      s.querySelectorAll('.clamp').forEach(fitDesc);
    });}
    window.addEventListener('load',fitAll);
  `;
  return '<!doctype html><html><head><meta charset="utf-8"><title>Paper sticker</title><style>' + css + '</style></head><body>' + d.stickers.map(one).join('') + '<scr' + 'ipt>' + script + '</scr' + 'ipt></body></html>';
}

// Batch-wise stock in / out (owner, 2026-11-03). The stock forms ask which batch:
// a Stock In opens a new one or adds to one, a stock-out names one or takes the
// oldest first. Every entry then records its batch(es) - the Batch column.
const _invBatchCache = new Map();   // item id -> its batches, for the forms open now
async function invBatchesOf(itemId) {
  try { const l = (await api('GET', `/api/inventory/${itemId}/batches`)).batches || []; _invBatchCache.set(itemId, l); return l; }
  catch (e) { console.error('Batches not loaded', itemId, e); _invBatchCache.set(itemId, []); return []; }
}
function invPkts(sheets, paperType) { const p = sheets / packetSize(paperType || ''); return (Number.isInteger(p) ? p : +p.toFixed(2)).toLocaleString(); }
// The batch picker. in: New batch (default) or Add to one. out: a tick box per batch
// with stock, the oldest ticked (owner, 2026-11-03); tick 2, 3 or more to take from
// them, oldest first. Left as it opened, more than the oldest holds carries on into
// the next batch. withItem: data-item-id for a brand line.
// An offcut item: no batches anywhere (owner, 2026-11-11).
function invIsOffcutItem(itemId) { const it = inventoryAll.find(x => Number(x.id) === Number(itemId)); return !!(it && it.is_offcut); }
function invBatchSelectHtml(itemId, dir, cls, withItem) {
  if (invIsOffcutItem(itemId)) return '';
  const it = inventoryAll.find(x => x.id === itemId);
  const list = _invBatchCache.get(itemId) || [];
  const u = it ? packetUnitLabel(it.paper_type).toLowerCase() : 'packets';
  const left = b => `${invPkts(b.left, it && it.paper_type)} ${u} left`;
  const attr = `class="${cls}"${withItem ? ` data-item-id="${itemId}"` : ''}`;
  if (dir === 'in') {
    const nextN = list.length ? list[list.length - 1].n + 1 : 1;
    return `<select ${attr} title="Which batch this stock goes into"><option value="">New batch &mdash; ${ordinalN(nextN)} (${esc(invBatchNo(nextN))})</option>`
      + list.map(b => `<option value="${b.n}">Add to the ${ordinalN(b.n)} (${esc(b.label)}) &middot; ${left(b)}</option>`).join('') + '</select>';
  }
  const have = list.filter(b => b.left > 0);
  if (!have.length) return '';
  return `<div ${attr} data-batch-ticks="1" title="Tick the batches to take it from">`
    + have.map((b, i) => `<div class="batch-line"><label class="batch-tick"><input type="checkbox" value="${b.n}"${i ? '' : ' checked data-first="1"'} onchange="invBatchTickChanged(this)"> <span><b>${ordinalN(b.n)}</b> ${esc(b.label)}<small>${left(b)}</small></span></label>`
      + `<input type="number" class="batch-amt" data-n="${b.n}" min="0" step="any" placeholder="${esc(u)}" title="How many ${esc(u)} from the ${ordinalN(b.n)} batch (leave blank to use the ticks)" oninput="invBatchAmtChanged(this)"></div>`).join('') + '</div>';
}
// What a tick-box picker says to the server: an amount typed on any batch - exactly those
// amounts ([{ n, sheets }]); else null when only the oldest is ticked (or none) - the oldest
// first, carrying on into the next - else the batches ticked.
function invBatchAmounts(box) {
  if (!box) return [];
  const it = inventoryAll.find(x => x.id === parseInt(box.dataset.itemId, 10));
  const ps = packetSize(it ? it.paper_type : '');
  return [...box.querySelectorAll('.batch-amt')].map(el => ({ n: parseInt(el.dataset.n, 10), sheets: boxSheets(el, ps) })).filter(x => x.sheets > 0);
}
// An amount typed on a batch: tick it, and the line's quantity becomes their total.
function invBatchAmtChanged(el) {
  const box = el.closest('[data-batch-ticks]'); if (!box) return;
  box.dataset.hand = '1';
  const cb = el.closest('.batch-line').querySelector('input[type=checkbox]');
  if (cb && parseFloat(el.value) > 0) cb.checked = true;
  const amts = invBatchAmounts(box);
  if (cb && !(parseFloat(el.value) > 0) && amts.length) cb.checked = false;   // emptied while others have amounts: not taken from
  if (!amts.length) return;
  const sheets = amts.reduce((a, x) => a + x.sheets, 0);
  const itemId = parseInt(box.dataset.itemId, 10);
  const it = inventoryAll.find(x => x.id === itemId);
  const ps = packetSize(it ? it.paper_type : '');
  const pk = +(sheets / ps).toFixed(2);
  if (box.id === 'stockout-batch') {
    const q = document.getElementById('stockout-qty'), p = document.getElementById('stockout-packets');
    if (q) q.value = sheets; if (p) p.value = pk;
    stockOutRecomputeWarning(itemId);
    return;
  }
  const tr = box.closest('tr[data-row]'); if (!tr) return;
  const idx = tr.dataset.row;
  const brand = tr.querySelector(`.bulkout-brand-qty[data-item-id="${itemId}"]`);
  if (brand) {
    brand.value = pk; brand.dataset.fillSheets = String(sheets); brand.dataset.fillShown = String(pk);
    bulkOutBrandSplitChanged(idx);
  } else {
    const q = tr.querySelector('.bulkout-qty'), p = tr.querySelector('.bulkout-packets');
    if (q) q.value = sheets; if (p) p.value = pk;
    bulkOutRecomputeWarning(idx);
  }
}
// Issuing one line to several jobs: each job's share of the typed batch amounts, in order.
function invBatchCarve(pool, itemId, batch, sheets) {
  if (!Array.isArray(batch) || !batch.some(x => x && typeof x === 'object')) return batch;
  if (!pool.has(itemId)) pool.set(itemId, batch.map(x => ({ ...x })));
  const left = pool.get(itemId), take = [];
  let need = sheets;
  for (const x of left) {
    if (need <= 0) break;
    const t = Math.min(x.sheets, need);
    if (t > 0) { take.push({ n: x.n, sheets: t }); x.sheets -= t; need -= t; }
  }
  return take;
}
function invBatchPicked(box) {
  if (!box) return null;
  const amts = invBatchAmounts(box);
  if (amts.length) return amts;
  const on = [...box.querySelectorAll('input[type=checkbox]:checked')];
  if (!on.length || (on.length === 1 && on[0].dataset.first)) return null;
  return on.map(x => parseInt(x.value, 10));
}
// Fills a form's batch box once that paper's batches are in.
async function invFillBatchBox(wrapId, itemId, dir, selId) {
  const wrap = document.getElementById(wrapId); if (!wrap) return;
  await invBatchesOf(itemId);
  if (!document.getElementById(wrapId)) return;   // the form was closed meanwhile
  const box = invBatchSelectHtml(itemId, dir, '', dir === 'out');
  wrap.innerHTML = box ? `<div class="form-group"><label class="form-label">${dir === 'in' ? 'Which batch?' : 'Take from which batch(es)?'}</label>${box.replace(/^<(select|div) /, `<$1 id="${selId}" `)}</div>` : '';
}
// Batches ticked that hold too little together, said before saving ('' when fine).
function invBatchShort(itemId, n, sheets) {
  if (Array.isArray(n) && n.some(x => x && typeof x === 'object')) {
    const list = _invBatchCache.get(itemId) || [];
    const sum = n.reduce((a, x) => a + x.sheets, 0);
    if (sum !== sheets) return `The batch amounts add up to ${sum.toLocaleString()} sheets, not the ${sheets.toLocaleString()} being issued. Make them match (or clear the batch amounts).`;
    const over = n.map(x => ({ x, b: list.find(b => b.n === x.n) })).filter(o => o.b && o.b.left < o.x.sheets);
    return over.length ? over.map(o => `The ${ordinalN(o.b.n)} batch (${o.b.label}) has ${Math.round(o.b.left).toLocaleString()} sheets left, less than the ${o.x.sheets.toLocaleString()} typed.`).join('\n') : '';
  }
  const ns = (Array.isArray(n) ? n : [n]).map(Number).filter(x => x > 0);
  if (!ns.length) return '';
  const bs = (_invBatchCache.get(itemId) || []).filter(x => ns.includes(x.n));
  const have = bs.reduce((t, b) => t + b.left, 0);
  if (!bs.length || have >= sheets) return '';
  const it = inventoryAll.find(x => x.id === itemId);
  return `The ${bs.map(b => `${ordinalN(b.n)} (${b.label})`).join(' + ')} batch${bs.length > 1 ? 'es have' : ' has'} ${Math.round(have).toLocaleString()} sheets left, less than the ${sheets.toLocaleString()} asked for${it ? ' of ' + [it.paper_type, it.size, it.brand].filter(Boolean).join(' · ') : ''}.`;
}
// The Batch cell of a ledger row: each batch it moved, with the amount when more than one.
function txBatchHtml(t) {
  if (t && t.item_id && invIsOffcutItem(t.item_id)) return '<span style="color:var(--text3)">&mdash;</span>';
  let alloc = t && t.batch_alloc;
  if (typeof alloc === 'string') { try { alloc = JSON.parse(alloc); } catch (e) { alloc = null; } }
  if (Array.isArray(alloc) && alloc.length) {
    const u = packetUnitLabel(t.paper_type || t.item_paper_type || '').toLowerCase();
    return alloc.map(a => `<div style="white-space:nowrap;font-weight:700;line-height:1.2;">${esc(a.label || invBatchNo(a.n, BATCH_ERA_START))}${alloc.length > 1 ? `<div style="font-weight:500;color:var(--text2);font-size:10.5px;margin-bottom:2px;">${invPkts(+a.sheets || 0, t.paper_type || t.item_paper_type)} ${u}</div>` : ''}</div>`).join('');
  }
  if (t && t.batch) return `<div style="white-space:nowrap;font-weight:700;">${esc(invBatchShown(t))}</div>`;
  return '<span style="color:var(--text3)">&mdash;</span>';
}
function stockInReasonChanged() {
  const w = document.getElementById('stock-batch-wrap');
  if (w) w.style.display = document.getElementById('stock-reason').value === 'delivery' ? '' : 'none';
  const sel = document.getElementById('stock-reason');
  let h = document.getElementById('stock-offcut-hint');
  if (sel && sel.value === 'offcut-in' && !h) {
    h = document.createElement('div'); h.id = 'stock-offcut-hint';
    h.style.cssText = 'font-size:11.5px;color:#0e7490;margin-top:4px;';
    h.textContent = 'This paper gets the OFFCUT tag; the entry goes to the Returns report.';
    sel.parentNode.appendChild(h);
  } else if (h && (!sel || sel.value !== 'offcut-in')) h.remove();
  offcutJobBoxSync('stock-reason', 'stock-job-wrap');
}
// Offcut stock in (owner, 2026-11-21): "Left over" asks for the job it was left over from; Adjustment does not.
function offcutJobBoxSync(reasonId, wrapId) {
  const r = document.getElementById(reasonId), w = document.getElementById(wrapId);
  if (r && w) w.style.display = r.value === 'left-over' ? '' : 'none';
}
// The job number box (E-number) for an offcut Left over.
function offcutJobBoxHtml(wrapId, inputId) {
  return `<div class="form-group" id="${wrapId}"><label class="form-label">Job No. *</label><input type="text" id="${inputId}" placeholder="left over from, e.g. 1007" inputmode="numeric" title="The job it was left over from - shows in the Offcut report's Job column"></div>`;
}
// Bulk rows: the batch box once a paper is picked.
async function bulkInRefreshBatch(idx) {
  const tr = document.querySelector(`#bulk-rows tr[data-row="${idx}"]`); if (!tr) return;
  const cell = tr.querySelector('.bulk-batch-cell');
  const itemId = parseInt(tr.querySelector('.bulk-item').value, 10);
  if (!cell) return;
  // Each row has its own Reason (owner, 2026-12-12) - the Stock In list: paper Delivery / Returned / Offcut /
  // Adjustment, a Patti item Patti / Adjustment. Only a Delivery has a batch.
  const rcell = tr.querySelector('.bulk-reason-cell');
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  if (rcell) {
    const was = (rcell.querySelector('.bulk-reason') || {}).value;
    rcell.innerHTML = it ? `<select class="bulk-reason" onchange="bulkInReasonChanged(${idx})">${stockReasonOptionsHtml(STOCK_IN_REASONS, it)}</select>` : '';
    const sel = rcell.querySelector('.bulk-reason');
    if (sel && was && [...sel.options].some(o => o.value === was)) sel.value = was;
  }
  if (!itemId) { cell.innerHTML = ''; return; }
  await invBatchesOf(itemId);
  cell.innerHTML = invBatchSelectHtml(itemId, 'in', 'bulk-batch', false);
  bulkInReasonChanged(idx);
}
function bulkInReasonChanged(idx) {
  const tr = document.querySelector(`#bulk-rows tr[data-row="${idx}"]`); if (!tr) return;
  const sel = tr.querySelector('.bulk-reason'), cell = tr.querySelector('.bulk-batch-cell');
  if (cell) cell.style.visibility = !sel || sel.value === 'delivery' ? '' : 'hidden';
}
async function bulkOutRefreshBatches(idx) {
  const tr = document.querySelector(`#bulkout-rows tr[data-row="${idx}"]`); if (!tr) return;
  const cell = tr.querySelector('.bulkout-batch-cell');
  const itemId = parseInt(tr.querySelector('.bulkout-item').value, 10);
  if (!cell) return;
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  if (!it || it.is_offcut) { cell.innerHTML = ''; return; }
  const members = paperGroupMembers(it);
  const ids = members.length > 1 ? [...members].sort((a, b) => (b.current_balance || 0) - (a.current_balance || 0)).map(m => m.id) : [itemId];
  await Promise.all(ids.map(invBatchesOf));
  // One box per brand line when the paper has several brands, in the brand lines' order.
  cell.innerHTML = ids.length > 1
    ? ids.map(id => { const m = inventoryAll.find(x => x.id === id); return `<div style="margin-top:3px;"><div style="font-size:10px;font-weight:600;text-transform:uppercase;color:var(--text2);">${esc((m && m.brand) || 'no brand')}</div>${invBatchSelectHtml(id, 'out', 'bulkout-batch', true)}</div>`; }).join('')
    : invBatchSelectHtml(itemId, 'out', 'bulkout-batch', true);
  bulkOutBatchesFollow(idx);
}
// The batches follow the amounts (owner, 2026-12-25: "I wrote it in PENDO, so why is NINGBO's batch ticked? And if I
// write 20 in NINGBO and it has one batch, 20 should be written in it too"): a brand with nothing to take has no batch
// ticked; a brand (or a one-brand paper) with an amount has it written on its batches, oldest first. A batch amount
// typed or a batch ticked by hand stays as it is, until that brand's amount is typed again.
function bulkOutBatchesFollow(idx) {
  const tr = document.querySelector(`#bulkout-rows tr[data-row="${idx}"]`); if (!tr) return;
  const rowItem = parseInt((tr.querySelector('.bulkout-item') || {}).value, 10);
  const brands = [...tr.querySelectorAll('.bulkout-brand-qty')];
  tr.querySelectorAll('.bulkout-batch[data-batch-ticks]').forEach(box => {
    if (box.dataset.hand === '1') return;
    const id = parseInt(box.dataset.itemId, 10);
    const it = inventoryAll.find(x => x.id === id);
    const ps = packetSize(it ? it.paper_type : '');
    let sheets = 0;
    if (brands.length) { const b = brands.find(el => parseInt(el.dataset.itemId, 10) === id); sheets = b ? boxSheets(b, ps) : 0; }
    else if (id === rowItem) sheets = parseInt((tr.querySelector('.bulkout-qty') || {}).value, 10) || 0;
    const list = _invBatchCache.get(id) || [];
    const lines = [...box.querySelectorAll('.batch-line')];
    let need = Math.max(0, sheets);
    lines.forEach((line, i) => {
      const cb = line.querySelector('input[type=checkbox]'), amt = line.querySelector('.batch-amt');
      if (!cb || !amt) return;
      const b = list.find(x => x.n === parseInt(amt.dataset.n, 10));
      // The last batch takes what is still left over - more than it holds is said before saving.
      const take = need <= 0 ? 0 : (i === lines.length - 1 ? need : Math.min(need, Math.max(0, Math.floor(b ? b.left : 0))));
      need -= take;
      cb.checked = take > 0;
      fillExact(amt, take, ps);
    });
  });
}
// A brand's amount typed by hand: its batches follow it again.
function bulkOutBatchHandOff(brandEl) {
  const tr = brandEl.closest('tr[data-row]'); if (!tr) return;
  const box = tr.querySelector(`.bulkout-batch[data-item-id="${brandEl.dataset.itemId}"]`);
  if (box) delete box.dataset.hand;
}
// A batch ticked by hand in a bulk row: the ticks rule that brand (the amounts the app wrote come off).
function invBatchTickChanged(cb) {
  const box = cb.closest('[data-batch-ticks]'); if (!box || !box.closest('#bulkout-rows')) return;
  box.dataset.hand = '1';
  box.querySelectorAll('.batch-amt').forEach(a => { if (a.dataset.fillShown && a.value === a.dataset.fillShown) fillExact(a, 0, 1); });
}
function bulkOutBatchOf(tr, itemId) {
  return invBatchPicked(tr.querySelector(`.bulkout-batch[data-item-id="${itemId}"]`));
}

