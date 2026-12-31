// ── Paper combobox ───────────────────────────────────────────
// Brand-agnostic paper picker: the PM chooses a paper GROUP
// (paper_type + size + gsm + is_offcut). Brand choice moves to the store
// keeper at Issue Stock time — a group with 2+ brands opens a split
// popup there, letting the store keeper pull from one brand or across
// several. Under the hood the job still stores inventory_item_id, but
// the value is a "representative" item in the group (the one with the
// highest balance) — server-side validation only checks paper_type +
// size + gsm + is_offcut, never brand.
//
// The hidden #f-inventory-item input holds that representative id so
// getFormData() / updateStockHint() keep working with no rename.

// Brands that were actually issued for this job — comma-joined, unique,
// uppercase-ready. Empty until the store keeper has issued something;
// used by the Edit modal's Brand cell so it's clear brand is decided at
// issuance time, not at job creation.
function jobDisplayBrands(j) {
  const items = Array.isArray(j && j.issued_items) ? j.issued_items : [];
  const seen = new Set();
  const brands = [];
  for (const x of items) {
    const b = (x && x.brand ? String(x.brand) : '').trim();
    if (!b) continue;
    const k = b.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    brands.push(b);
  }
  return brands.join(', ');
}

// Job card paper pickers: every word typed must appear, in any order, and
// "offcut" / "fresh" find those papers (owner, 2026-10-13 - typing
// "offcut" used to match only papers whose brand/supplier said so).
// Offcut waiting in the Offcut / Returns queue, in the job card's paper pickers (owner, 2026-12-11: it is not a paper
// item any more, so it never showed there). One row per paper / size / gsm, on top; picking it puts that paper on the
// job (made with no stock when there is none, e.g. a 20x10 offcut) - the job tile then offers Issue Offcut Stock.
// Which job's offcut a job card's paper was picked from (owner, 2026-12-11): saved on the job (particulars.offcut_from,
// and on its 2nd / 3rd paper), shown under the paper and on the printed card. A normal pick clears it.
const OQ_SEL_SUFFIX = { paperSelect: '', paperSelect2: '-2', paperSelect3: '-3' };
function oqFromJson(f) { return f && f.job_id ? JSON.stringify(f) : ''; }
function oqFromRead(suf) { try { const v = (document.getElementById('f-oq-from' + suf) || {}).value; return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function oqFromText(f) { return !f || !f.job_id ? '' : (f.kind === 'return' ? 'Sent back from' : 'Offcut from') + ' E-' + f.job_id + (f.coming && offcutComingRows().some(x => x.job_id === f.job_id) ? ' (comes when E-' + f.job_id + ' is issued)' : ''); }
function oqFromHtml(f) {
  if (!f || !f.job_id) return '';
  return `<div style="margin-top:3px;font-size:11px;font-weight:700;color:#155e75;"><span style="display:inline-block;background:#cffafe;color:#155e75;box-shadow:inset 0 0 0 1px #67e8f9;font-size:9.5px;padding:1px 6px;border-radius:6px;margin-right:5px;font-weight:800;">${f.kind === 'return' ? 'RETURN' : 'OFFCUT'}</span>${esc(oqFromText(f))}</div>`;
}
// The job card's paper is the paper of a row waiting in the queue, but was not picked from it: say so, and let the PM
// mark it as that offcut (Save Changes then issues it to the job).
function oqQueueHintHtml(itemId, suf) {
  const it = itemId ? inventoryAll.find(i => i.id === Number(itemId)) : null;
  if (!it || it.is_offcut) return '';
  const rows = offcutQueuePending().filter(q => oqNorm(q.paper_type) === oqNorm(it.paper_type) && oqNorm(q.size) === oqNorm(it.size) && oqNorm(q.gsm) === oqNorm(it.gsm) && Number(q.job_id) !== Number(_editingJobId));
  return rows.map(q => `<div style="margin-top:3px;font-size:11px;color:#155e75;">${oqPkts(q, q.remaining)} of this paper wait in the Offcut queue (from E-${q.job_id}) <button type="button" class="btn btn-sm" style="padding:1px 7px;font-size:10.5px;${OFFCUT_BTN_STYLE}" onclick="oqUseQueued(${q.id}, '${suf}')">Use it on this job</button></div>`).join('');
}
function oqUseQueued(qid, suf) {
  const q = oqFind(qid);
  if (!q || !_editingJobId) return;
  oqFromSet(suf, { job_id: q.job_id, queue_id: q.id, kind: q.kind });
  oqPlanSet({ qid: q.id, jobId: Number(_editingJobId), source: suf === '-2' ? 'secondary' : suf === '-3' ? 'third' : 'primary' });
}
// Issue to job → that job's card with the paper filled in (owner, 2026-12-11): a job not issued yet gets it as its
// paper, an issued one as its 2nd paper (3rd when it has a 2nd). Save Changes then issues the offcut to the job.
let _oqPlan = null;   // { qid, jobId, source, packets }
function oqPlanSet(plan) {
  _oqPlan = plan;
  const host = (document.getElementById('f-editing-id') || {}).closest ? document.getElementById('f-editing-id').closest('.modal') : null;
  const old = document.getElementById('oq-plan-banner');
  if (old) old.remove();
  const q = plan ? oqFind(plan.qid) : null;
  if (!host || !q) return;
  const where = plan.source === 'primary' ? 'its paper' : plan.source === 'secondary' ? 'its 2nd paper' : 'its 3rd paper';
  const div = document.createElement('div');
  div.id = 'oq-plan-banner';
  div.style.cssText = 'margin:0 0 10px;padding:8px 12px;border-radius:8px;background:#ecfeff;border:1px solid #67e8f9;color:#155e75;font-size:12.5px;font-weight:600;';
  div.innerHTML = `${q.kind === 'offcut' ? 'Offcut' : 'Sent-back paper'} from E-${q.job_id} (${esc(oqPaper(q))}, ${oqPkts(q, q.remaining)} waiting) goes on this job as ${where}. Press <b>Save Changes</b> and it is issued to the job.`;
  host.insertBefore(div, host.firstChild);
}
async function oqPlanIntoJob(qid, jobId, pkts) {
  const q = oqFind(qid);
  const j = (jobs || []).find(x => x && x.id === jobId);
  if (!q) return;
  if (!j || j.deleted_at) { notify(`Job E-${jobId} not found`); return; }
  const p = j.particulars || {};
  let source = 'primary';
  if (issuedPrimarySheets(j) > 0) {
    if (!(p.secondary_paper && p.secondary_paper.inventory_item_id)) source = 'secondary';
    else if (!(p.third_paper && p.third_paper.inventory_item_id)) source = 'third';
    else { notify(`E-${jobId} is issued and already has a 2nd and 3rd paper - there is no place to add this one.`); return; }
  }
  const same = it => it && !it.is_offcut && !!it.offcut_paper === (q.kind === 'offcut') && !it.deleted_at && oqNorm(it.paper_type) === oqNorm(q.paper_type) && oqNorm(it.size) === oqNorm(q.size) && oqNorm(it.gsm) === oqNorm(q.gsm);
  let it = inventory.find(same);
  if (!it) {
    try {
      const out = await api('POST', `/api/offcut-queue/${qid}/item`);
      await loadInventory();
      it = inventoryAll.find(x => x.id === out.item_id);
    } catch (e) { notify('Error: ' + e.message); return; }
  }
  if (!it) return;
  closeModal();
  openEdit(jobId);
  await new Promise(r => setTimeout(r, 60));
  const from = { job_id: q.job_id, queue_id: q.id, kind: q.kind };
  const fire = el => { if (el) { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } };
  if (source === 'primary') {
    paperSelect(it.id);
    oqFromSet('', from);
  } else {
    const n = source === 'secondary' ? '2' : '3';
    const cb = document.getElementById(source === 'secondary' ? 'f-use-second-paper' : 'f-use-third-paper');
    if (cb && !cb.checked) { cb.checked = true; (source === 'secondary' ? toggleSecondPaper : toggleThirdPaper)(); }
    (source === 'secondary' ? paperSelect2 : paperSelect3)(it.id);
    const pk = document.getElementById('f-packets-' + n);
    if (pk) { pk.value = pkts; fire(pk); }
    oqFromSet('-' + n, from);
  }
  oqPlanSet({ qid: q.id, jobId, source });
}
// After the job card is saved: issue the offcut it was planned with.
async function oqRunPlan(plan) {
  const q = oqFind(plan.qid);
  const j = (jobs || []).find(x => x && x.id === plan.jobId);
  if (!q || !j) return;
  const ps = q.ps || packetSize(q.paper_type);
  let sheets;
  if (plan.source === 'primary') {
    const need = jobStockNeedSheets(j);
    sheets = Math.min(q.remaining, need > 0 ? need : q.remaining);
  } else {
    const ref = (j.particulars || {})[plan.source === 'secondary' ? 'secondary_paper' : 'third_paper'] || {};
    sheets = Math.min(q.remaining, Math.round((parseFloat(ref.packets) || 0) * ps));
  }
  if (!(sheets > 0)) return;
  showSaving(true);
  try {
    const r = await api('POST', `/api/offcut-queue/${q.id}/issue`, { job_id: plan.jobId, packets: +(sheets / ps).toFixed(4), source: plan.source });
    if (r && r.job) { const k = (jobs || []).findIndex(x => x && x.id === r.job.id); if (k >= 0) jobs[k] = r.job; }
    notify(`Saved - ${oqPkts(q, sheets)} of the offcut from E-${q.job_id} issued to E-${plan.jobId}` + (r && r.left > 0 ? ' (the rest still waits in the queue)' : ''));
    await Promise.all([loadInventory(), loadOffcutQueue()]);
    render();
  } catch (e) { notify('Saved, but the offcut was not issued: ' + e.message + ' - issue it from the Offcut Queue.'); }
  showSaving(false);
}
function oqFromSet(suf, f) {
  const h = document.getElementById('f-oq-from' + suf), d = document.getElementById('oq-from' + suf);
  if (h) h.value = oqFromJson(f);
  if (d) d.innerHTML = oqFromHtml(f);
  // A normal pick on that paper drops a planned offcut issue for it.
  const src = suf === '-2' ? 'secondary' : suf === '-3' ? 'third' : 'primary';
  if (!f && _oqPlan && _oqPlan.source === src) oqPlanSet(null);
}
function oqNorm(v) { return String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ''); }
function oqPickerRowsHtml(q, selectFn) {
  const editId = (_editingJobId && document.getElementById('f-inventory-item')) ? Number(_editingJobId) : null;
  const coming = offcutComingRows().filter(r => r.job_id !== editId && paperPickerHit({ ...r, is_offcut: true }, q)).map(c => `<div class="combo-item" style="background:#dbeafe;" onclick="oqPickComing(${c.job_id}, '${c.source}', '${selectFn}')" title="Offcut of E-${c.job_id}, not issued yet - it joins the Offcut queue on the issue. Pick it to put this paper on this job now, then give it from E-${c.job_id} (Issue Offcut Stock) after the issue">
      <span style="color:#1e3a8a;">${esc([c.paper_type, c.size, c.gsm ? c.gsm + 'gsm' : ''].filter(Boolean).join(' · '))}${OQ_COMING_TAG.replace('margin', 'margin-left:6px;margin').replace('background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;', 'background:#bfdbfe;color:#1d4ed8;border:1px solid #60a5fa;')}<span class="combo-group-tag" style="margin-left:6px;">from E-${c.job_id} when issued</span></span>
      <span class="combo-bal" style="color:#1d4ed8;">${oqPkts(c, c.remaining)} coming</span>
    </div>`).join('');
  const rows = offcutQueuePending().filter(r => paperPickerHit({ ...r, is_offcut: true }, q));
  if (!rows.length) return coming;
  const groups = new Map();
  for (const r of rows) {
    const k = [oqNorm(r.paper_type), oqNorm(r.size), oqNorm(r.gsm)].join('|');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return [...groups.values()].map(g => {
    const r = g[0], sheets = g.reduce((a, x) => a + x.remaining, 0);
    const from = [...new Set(g.map(x => 'E-' + x.job_id))].join(', ');
    return `<div class="combo-item" style="background:#ecfeff;" onclick="oqPickPaper(${r.id}, '${selectFn}')" title="Waiting in the Offcut / Returns queue - pick it to put this paper on this job, then give it from the job it came from (Issue Offcut Stock) or from the Offcut Queue">
      <span>${esc([r.paper_type, r.size, r.gsm ? r.gsm + 'gsm' : ''].filter(Boolean).join(' · '))}<span style="display:inline-block;background:#cffafe;color:#155e75;box-shadow:inset 0 0 0 1px #67e8f9;font-size:9px;padding:1px 5px;border-radius:6px;margin-left:6px;font-weight:700;">IN OFFCUT QUEUE</span><span class="combo-group-tag" style="margin-left:6px;">from ${esc(from)}</span></span>
      <span class="combo-bal">${oqPkts(r, sheets)} waiting</span>
    </div>`;
  }).join('') + coming;
}
async function oqPickComing(jobId, source, selectFn) {
  const c = offcutComingRows().find(x => x.job_id === jobId && x.source === source);
  if (!c) return;
  const same = it => it && !it.is_offcut && !!it.offcut_paper && !it.deleted_at && oqNorm(it.paper_type) === oqNorm(c.paper_type) && oqNorm(it.size) === oqNorm(c.size) && oqNorm(it.gsm) === oqNorm(c.gsm);
  let it = inventory.find(same);
  if (!it) {
    try {
      const out = await api('POST', '/api/offcut-queue/coming-item', { job_id: jobId, source });
      await loadInventory();
      it = inventoryAll.find(x => x.id === out.item_id);
    } catch (e) { notify('Error: ' + e.message); return; }
  }
  if (it && typeof window[selectFn] === 'function') {
    window[selectFn](it.id);
    oqFromSet(OQ_SEL_SUFFIX[selectFn], { job_id: c.job_id, coming: true, kind: 'offcut' });
  }
}
async function oqPickPaper(qid, selectFn) {
  const r = oqFind(qid);
  if (!r) return;
  const same = it => it && !it.is_offcut && !!it.offcut_paper === (r.kind === 'offcut') && !it.deleted_at && oqNorm(it.paper_type) === oqNorm(r.paper_type) && oqNorm(it.size) === oqNorm(r.size) && oqNorm(it.gsm) === oqNorm(r.gsm);
  let it = inventory.find(same);
  if (!it) {
    try {
      const out = await api('POST', `/api/offcut-queue/${qid}/item`);
      await loadInventory();
      it = inventoryAll.find(x => x.id === out.item_id);
    } catch (e) { notify('Error: ' + e.message); return; }
  }
  if (it && typeof window[selectFn] === 'function') {
    window[selectFn](it.id);
    oqFromSet(OQ_SEL_SUFFIX[selectFn], { job_id: r.job_id, queue_id: r.id, kind: r.kind });
    // On a job being edited, Save Changes then issues it to the job.
    if (_editingJobId && document.getElementById('f-editing-id')) oqPlanSet({ qid: r.id, jobId: Number(_editingJobId), source: selectFn === 'paperSelect2' ? 'secondary' : selectFn === 'paperSelect3' ? 'third' : 'primary' });
  }
}
function paperPickerHit(it, q) {
  if (!q) return true;
  return searchMatch(`${it.paper_type || ''} ${it.size || ''} ${it.gsm || ''} ${it.gsm ? it.gsm + 'gsm' : ''} ${it.brand || ''} ${it.supplier || ''} ${it.is_offcut ? 'offcut' : 'fresh'} ${isPattiItem(it) ? 'patti' : ''}`, q);
}
// Group key used everywhere in the picker + the availability hint.
function paperGroupKey(it) {
  // An offcut paper (Add Paper Item's Offcut tick) is a group of its own, apart from the fresh paper of that size.
  return [it.paper_type || '', it.size || '', String(it.gsm || ''), it.is_offcut ? 'offcut' : it.offcut_paper ? 'offcut-paper' : 'fresh'].join('||');
}
// All inventory items in the same group as `it`. Used for pooled
// balance display + as the split-popup source list.
function paperGroupMembers(it) {
  const key = paperGroupKey(it);
  return inventory.filter(x => paperGroupKey(x) === key);
}
// Group-only label — no brand shown. Prefixed OFFCUT · for cut leftovers.
// The paper lists (owner, 2026-12-15): the OFFCUT / PATTI word in its colour - offcut blue, Patti orange.
function paperGroupLabelHtml(it) {
  const label = esc(paperGroupLabel(it));
  if (!isOffcutLike(it)) return label;
  const word = esc(offcutWordOf(it));
  const col = isPattiItem(it) ? '#b45309' : '#1d4ed8';
  return label.startsWith(word + ' · ') ? `<b style="color:${col};">${word}</b>` + label.slice(word.length) : label;
}
function paperGroupLabel(it) {
  // OFFCUT also for an offcut paper item / paper tagged OFFCUT (owner, 2026-12-12) - the job card says it.
  const prefix = isOffcutLike(it) ? offcutWordOf(it) + ' · ' : '';
  return `${prefix}${it.paper_type}${it.size?' · '+it.size:''}${it.gsm?' · '+it.gsm+'gsm':''}`;
}
// 2nd-paper picker: parallel of the primary picker. Only rendered when
// the "+ Add 2nd paper" checkbox is on. Selection is stored in the
// hidden #f-inventory-item-2 field and read on Save into
// particulars.secondary_paper = { inventory_item_id, packets }.
function toggleSecondPaper() {
  const cb = document.getElementById('f-use-second-paper');
  const row = document.getElementById('second-paper-row');
  if (!cb || !row) return;
  row.style.display = cb.checked ? '' : 'none';
  renderCutPreview();
  // Show/hide the "+ secondary" boxes in the Sheets & Packets cells, and
  // shrink/grow the primary boxes so the layout matches.
  const pktPlus   = document.getElementById('packets-plus-sec');
  const shtPlus   = document.getElementById('sheets-plus-sec');
  const cutPlus   = document.getElementById('cut-plus-sec');
  const primPkEl  = document.getElementById('f-packets');
  const primShEl  = document.getElementById('f-sheets');
  const secPkEl   = document.getElementById('f-packets-2');
  const secShEl   = document.getElementById('f-sheets-2');
  const pwrap     = document.getElementById('f-packets-wrap');
  const swrap     = document.getElementById('f-sheets-wrap');
  const splitStyle  = 'flex:1 1 0;min-width:0;text-align:center;';
  const singleStyle = 'flex:1;min-width:0;';
  // Sheets Qty stacks rather than splitting side by side (see the card markup),
  // so its box is full width whether or not there is a 2nd paper.
  const shSplitStyle  = 'width:100%;box-sizing:border-box;text-align:center;';
  const shSingleStyle = 'width:100%;box-sizing:border-box;';
  if (cb.checked) {
    if (pktPlus) pktPlus.style.display = 'inline-flex';
    if (shtPlus) shtPlus.style.display = 'inline-flex';
    if (cutPlus) cutPlus.style.display = 'inline-flex';
    if (primPkEl) primPkEl.style.cssText = splitStyle;
    if (primShEl) primShEl.style.cssText = shSplitStyle;
    // Lock the current totals — a fresh 2nd paper starts at 0 secondary,
    // so primary stays = the total until the user types a secondary qty.
    if (pwrap) pwrap.dataset.lockTotal = String(jobFormTotalPackets());
    if (swrap) swrap.dataset.lockTotal = String(jobFormTotalSheets());
    refreshSecondPaperWarning();
  } else {
    // Collapse back to a single total box: fold the secondary back into
    // the primary so nothing is lost, then clear the 2nd-paper inputs.
    // Main gets every sheet back; its packets follow from them at its own
    // packet size and cut (the others' packets may be a different cut).
    const allSheets = jobFormTotalSheets();
    const mainPkBack = jobMainPacketsForSheets(allSheets);
    if (primPkEl) primPkEl.value = String((mainPkBack !== null ? mainPkBack : jobFormTotalPackets()) || '');
    if (primShEl) primShEl.value = String(allSheets || '');
    if (pktPlus) pktPlus.style.display = 'none';
    if (shtPlus) shtPlus.style.display = 'none';
    if (cutPlus) cutPlus.style.display = 'none';
    if (primPkEl) primPkEl.style.cssText = singleStyle;
    if (primShEl) primShEl.style.cssText = shSingleStyle;
    const search = document.getElementById('paper-search-2');
    const hidden = document.getElementById('f-inventory-item-2');
    const warn = document.getElementById('second-paper-warning');
    if (search) search.value = '';
    if (hidden) hidden.value = '';
    if (secPkEl) secPkEl.value = '';
    if (secShEl) secShEl.value = '';
    if (warn) warn.textContent = '';
    // The 3rd paper only exists beside a 2nd one - it was folded into the
    // main boxes above with the rest of the total.
    jobClearThirdPaper();
  }
  // Repaint the primary stock hint too — toggling the 2nd paper on/off
  // changes the primary need shown there (total − 2nd packets).
  if (typeof updateStockHint === 'function') updateStockHint();
}
function refreshSecondPaperWarning() {
  const warn = document.getElementById('second-paper-warning');
  if (!warn) return;
  warn.textContent = '';
  updateStockHint2();
  const primaryId = parseInt((document.getElementById('f-inventory-item')||{}).value, 10);
  const secondaryId = parseInt((document.getElementById('f-inventory-item-2')||{}).value, 10);
  if (!Number.isFinite(primaryId) || !Number.isFinite(secondaryId)) return;
  if (primaryId === secondaryId) {
    warn.innerHTML = '&#9888; 2nd paper is the SAME item as the primary — pick a different one.';
    return;
  }
  const p = inventoryAll.find(x => x.id === primaryId);
  const s = inventoryAll.find(x => x.id === secondaryId);
  if (!p || !s) return;
  // Cutting Size / GSM is the "working size" the primary paper is
  // cut down TO — an offcut leftover from that cut is a valid 2nd
  // paper source, so we accept the 2nd matching EITHER the primary
  // size OR the cutting size (paper_type + gsm still required).
  const cuttingRaw = (document.getElementById('f-cutting-size')||{}).value || '';
  const cuttingSize = (cuttingRaw.split('/')[0] || '').trim();
  const paperMatch = (p.paper_type || '') === (s.paper_type || '');
  const gsmMatch   = String(p.gsm || '') === String(s.gsm || '');
  const primarySizeMatch = (p.size || '').toLowerCase() === (s.size || '').toLowerCase();
  // An offcut / sheet at least as big as the cutting size, either way round,
  // can be cut to it (13.5x22 covers 22x13) - not only an exact size match.
  const dims = t => { const m = String(t || '').toLowerCase().match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/); return m ? [parseFloat(m[1]), parseFloat(m[2])] : null; };
  const fits = (have, want) => { const a = dims(have), b = dims(want); return !!(a && b && ((a[0] >= b[0] && a[1] >= b[1]) || (a[0] >= b[1] && a[1] >= b[0]))); };
  const cuttingSizeMatch = !!cuttingSize && fits(s.size, cuttingSize);
  const specsMatch = paperMatch && gsmMatch && (primarySizeMatch || cuttingSizeMatch);
  if (!specsMatch) {
    const wantedSizes = [p.size || '', cuttingSize].filter(Boolean).join(' or ');
    warn.innerHTML = `&#9888; 2ND PAPER SPECS DO NOT MATCH (or too small) — primary is ${esc(p.paper_type)} ${esc(p.size||'')} ${p.gsm ? esc(p.gsm)+'gsm' : ''}${cuttingSize ? ` (cutting size ${esc(cuttingSize)})` : ''}, 2nd is ${esc(s.paper_type)} ${esc(s.size||'')} ${s.gsm ? esc(s.gsm)+'gsm' : ''}. Should be ${esc(p.paper_type)} ${p.gsm ? esc(p.gsm)+'gsm' : ''} at ${esc(wantedSizes)}${cuttingSize ? ' (or any size big enough to cut ' + esc(cuttingSize) + ')' : ''}.`;
  }
}
// Availability hint below the 2nd paper picker — mirrors the primary
// picker's stock-hint span so the store keeper (and PM) can see the
// balance of the 2nd source at a glance without opening Inventory.
function updateStockHint2() {
  const hint = document.getElementById('stock-hint-2');
  if (!hint) return;
  const secondaryId = parseInt((document.getElementById('f-inventory-item-2')||{}).value, 10);
  if (!Number.isFinite(secondaryId)) { hint.textContent = ''; return; }
  const it = inventoryAll.find(x => x.id === secondaryId);
  if (!it) { hint.textContent = ''; return; }
  const ps   = packetSize(it.paper_type);
  const unit = packetUnitLabel(it.paper_type);
  const balSheets  = it.current_balance || 0;
  const balPackets = ps ? (balSheets / ps) : 0;
  const pStr = Number.isInteger(balPackets) ? String(balPackets) : (+balPackets.toFixed(2)).toString();
  hint.innerHTML = `Available: <b>${pStr} ${unit}</b> <span style="color:#1e40af;">(${balSheets.toLocaleString()} sheets)</span>`;
}
// The 2nd / 3rd paper help line - shown on a click of either badge (owner, 2026-10-21).
function jobExtraPaperHelp() {
  const el = document.getElementById('extra-paper-help');
  if (el) el.style.display = el.style.display === 'none' ? '' : 'none';
}
// ── 3rd paper: toggle, warning, stock hint ──
function toggleThirdPaper() {
  const cb = document.getElementById('f-use-third-paper');
  const block = document.getElementById('third-paper-block');
  if (!cb || !block) return;
  setTimeout(renderCutPreview, 0);
  if (cb.checked) {
    block.style.display = '';
    ['packets-plus-third', 'sheets-plus-third', 'cut-plus-third'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'inline-flex'; });
    // A fresh 3rd paper starts at 0, so the main paper keeps the rest.
    const pwrap = document.getElementById('f-packets-wrap');
    const swrap = document.getElementById('f-sheets-wrap');
    if (pwrap) pwrap.dataset.lockTotal = String(jobFormTotalPackets());
    if (swrap) swrap.dataset.lockTotal = String(jobFormTotalSheets());
    refreshThirdPaperWarning();
  } else {
    // Fold the 3rd paper's packets / sheets back into the main paper, then clear it.
    const pk3 = parseFloat((document.getElementById('f-packets-3')||{}).value) || 0;
    const sh3 = parseFloat((document.getElementById('f-sheets-3')||{}).value) || 0;
    const primPkEl = document.getElementById('f-packets');
    const primShEl = document.getElementById('f-sheets');
    const mainShBack = (parseFloat((primShEl || {}).value) || 0) + sh3;
    const mainPkBack = jobMainPacketsForSheets(mainShBack);
    if (primPkEl && (pk3 || sh3)) primPkEl.value = String(mainPkBack !== null ? mainPkBack : +((parseFloat(primPkEl.value) || 0) + pk3).toFixed(2));
    if (primShEl && sh3) primShEl.value = String(mainShBack);
    jobClearThirdPaper();
  }
  if (typeof updateStockHint === 'function') updateStockHint();
}
// Hide and empty the 3rd paper (no folding - the caller has dealt with its numbers).
function jobClearThirdPaper() {
  const cb = document.getElementById('f-use-third-paper');
  if (cb) cb.checked = false;
  const block = document.getElementById('third-paper-block');
  if (block) block.style.display = 'none';
  ['packets-plus-third', 'sheets-plus-third', 'cut-plus-third'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
  ['paper-search-3', 'f-inventory-item-3', 'f-packets-3', 'f-sheets-3'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  const cut = document.getElementById('f-sheet-cut-3'); if (cut) cut.value = '1/1';
  const warn = document.getElementById('third-paper-warning'); if (warn) warn.textContent = '';
  const hint = document.getElementById('stock-hint-3'); if (hint) hint.textContent = '';
}
function refreshThirdPaperWarning() {
  const warn = document.getElementById('third-paper-warning');
  if (!warn) return;
  warn.textContent = '';
  updateStockHint3();
  const primaryId = parseInt((document.getElementById('f-inventory-item')||{}).value, 10);
  const secondId = parseInt((document.getElementById('f-inventory-item-2')||{}).value, 10);
  const thirdId = parseInt((document.getElementById('f-inventory-item-3')||{}).value, 10);
  if (!Number.isFinite(thirdId)) return;
  if (thirdId === primaryId || thirdId === secondId) {
    warn.innerHTML = `&#9888; 3rd paper is the SAME item as the ${thirdId === primaryId ? 'primary' : '2nd paper'} — pick a different one.`;
    return;
  }
  if (!Number.isFinite(primaryId)) return;
  const p = inventoryAll.find(x => x.id === primaryId);
  const s = inventoryAll.find(x => x.id === thirdId);
  if (!p || !s) return;
  // Same check as the 2nd paper: paper type + gsm, at the main size or big
  // enough to cut the cutting size.
  const cuttingRaw = (document.getElementById('f-cutting-size')||{}).value || '';
  const cuttingSize = (cuttingRaw.split('/')[0] || '').trim();
  const dims = t => { const m = String(t || '').toLowerCase().match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/); return m ? [parseFloat(m[1]), parseFloat(m[2])] : null; };
  const fits = (have, want) => { const a = dims(have), b = dims(want); return !!(a && b && ((a[0] >= b[0] && a[1] >= b[1]) || (a[0] >= b[1] && a[1] >= b[0]))); };
  const specsMatch = (p.paper_type || '') === (s.paper_type || '') && String(p.gsm || '') === String(s.gsm || '')
    && ((p.size || '').toLowerCase() === (s.size || '').toLowerCase() || (!!cuttingSize && fits(s.size, cuttingSize)));
  if (!specsMatch) {
    const wantedSizes = [p.size || '', cuttingSize].filter(Boolean).join(' or ');
    warn.innerHTML = `&#9888; 3RD PAPER SPECS DO NOT MATCH (or too small) — primary is ${esc(p.paper_type)} ${esc(p.size||'')} ${p.gsm ? esc(p.gsm)+'gsm' : ''}${cuttingSize ? ` (cutting size ${esc(cuttingSize)})` : ''}, 3rd is ${esc(s.paper_type)} ${esc(s.size||'')} ${s.gsm ? esc(s.gsm)+'gsm' : ''}. Should be ${esc(p.paper_type)} ${p.gsm ? esc(p.gsm)+'gsm' : ''} at ${esc(wantedSizes)}${cuttingSize ? ' (or any size big enough to cut ' + esc(cuttingSize) + ')' : ''}.`;
  }
}
function updateStockHint3() {
  const hint = document.getElementById('stock-hint-3');
  if (!hint) return;
  const thirdId = parseInt((document.getElementById('f-inventory-item-3')||{}).value, 10);
  const it = Number.isFinite(thirdId) ? inventoryAll.find(x => x.id === thirdId) : null;
  if (!it) { hint.textContent = ''; return; }
  const ps = packetSize(it.paper_type);
  const balSheets = it.current_balance || 0;
  const balPackets = ps ? (balSheets / ps) : 0;
  const pStr = Number.isInteger(balPackets) ? String(balPackets) : (+balPackets.toFixed(2)).toString();
  hint.innerHTML = `Available: <b>${pStr} ${packetUnitLabel(it.paper_type)}</b> <span style="color:#1e40af;">(${balSheets.toLocaleString()} sheets)</span>`;
}
// Paper box -> its hidden chosen-paper field. When the typed text is no
// longer the chosen paper's label (cleared, or typing a new search) the
// choice is dropped, so Save never sends a paper the box doesn't show.
// Returns true when it dropped one.
function paperDropStaleChoice(searchId, hiddenId) {
  const input = document.getElementById(searchId);
  const hidden = document.getElementById(hiddenId);
  if (!input || !hidden || !hidden.value) return false;
  const it = inventoryAll.find(x => x.id === parseInt(hidden.value, 10));
  // Unchanged from what the box showed (a missing item shows an empty box) - keep it.
  if (input.value.trim() === (it ? paperGroupLabel(it) : '')) return false;
  hidden.value = '';
  if (hidden.dataset) hidden.dataset.balance = '';
  // The hidden Size / GSM was filled in FROM the main paper (paperSelect) -
  // it goes with it, or the print keeps showing the old paper's size.
  if (hiddenId === 'f-inventory-item') { const sz = document.getElementById('f-size'); if (sz) sz.value = ''; }
  return true;
}
// Closing a list with nothing chosen leaves no half-typed search behind.
function paperClearUnchosenText(searchId, hiddenId) {
  const input = document.getElementById(searchId);
  const hidden = document.getElementById(hiddenId);
  if (input && hidden && !hidden.value && input.value.trim()) input.value = '';
}
function paperOpen2() {
  const list = document.getElementById('paper-list-2');
  if (!list) return;
  list.style.display = 'block';
  paperFilter2();
}
function paperClose2() {
  const list = document.getElementById('paper-list-2');
  if (list) list.style.display = 'none';
  paperClearUnchosenText('paper-search-2', 'f-inventory-item-2');
}
function paperFilter2() {
  const input = document.getElementById('paper-search-2');
  const list  = document.getElementById('paper-list-2');
  if (!input || !list) return;
  if (paperDropStaleChoice('paper-search-2', 'f-inventory-item-2') && typeof refreshSecondPaperWarning === 'function') refreshSecondPaperWarning();
  const q = (input.value || '').toLowerCase().trim();
  const filtered = inventory.filter(it => paperPickerHit(it, q));
  const oqHtml = oqPickerRowsHtml(q, 'paperSelect2');
  if (!filtered.length) {
    list.innerHTML = oqHtml || '<div class="combo-empty">No matching paper found</div>';
    return;
  }
  const order  = [];
  const groups = new Map();
  for (const it of filtered) {
    const k = paperGroupKey(it);
    if (!groups.has(k)) { groups.set(k, []); order.push(k); }
    groups.get(k).push(it);
  }
  // Match set for the 2nd picker — an offcut lights up lemon-yellow
  // only when its size matches the primary paper's size OR the cutting
  // size AND its paper_type + gsm match the primary. Same "reusable
  // leftover of THIS paper" signal as the primary picker.
  const primaryId2 = parseInt((document.getElementById('f-inventory-item')||{}).value, 10);
  const primaryItem2 = Number.isFinite(primaryId2) ? inventoryAll.find(x => x.id === primaryId2) : null;
  const wantedSizes2 = (() => {
    const s = new Set();
    // Case-insensitive — cutting size may be typed as "20X15" while
    // inventory items are stored as "20x15".
    if (primaryItem2 && primaryItem2.size) s.add(primaryItem2.size.toLowerCase());
    const cutRaw = ((document.getElementById('f-cutting-size')||{}).value || '').split('/')[0];
    if (cutRaw && cutRaw.trim()) s.add(cutRaw.trim().toLowerCase());
    return s;
  })();
  order.sort((a, b) => offcutGroupFits(groups.get(b), wantedSizes2, primaryItem2) - offcutGroupFits(groups.get(a), wantedSizes2, primaryItem2));
  list.innerHTML = oqHtml + order.map(k => {
    const items = groups.get(k);
    const rep = [...items].sort((a, b) => (b.current_balance || 0) - (a.current_balance || 0))[0];
    const totalSheets = items.reduce((a, x) => a + (x.current_balance || 0), 0);
    const cls = totalSheets <= 0 ? 'combo-item out' : 'combo-item';
    const paperMatches2 = primaryItem2
      ? ((rep.paper_type || '') === (primaryItem2.paper_type || '') && String(rep.gsm || '') === String(primaryItem2.gsm || ''))
      : true;   // no primary yet → just size
    const isMatchingOffcut2 = paperMatches2 && offcutGroupFits(items, wantedSizes2, null);
    const offcutBg = '';   // store offcut: no shade, OFFCUT in blue (owner, 2026-12-15)
    const offcutTag = isPattiItem(rep) ? PATTI_TAG_HTML : (rep.is_offcut || items.some(x => x.offcut_tagged)) ? '<span style="display:inline-block;background:#cffafe;color:#155e75;box-shadow:inset 0 0 0 1px #67e8f9;font-size:9px;padding:1px 5px;border-radius:6px;margin-left:6px;font-weight:700;">OFFCUT</span>' : '';
    return `<div class="${cls}" style="${offcutBg}" onclick="paperSelect2(${rep.id})">
      <span>${paperGroupLabelHtml(rep)}${offcutTag}</span>
      <span class="combo-bal">${totalSheets.toLocaleString()} sheets</span>
    </div>`;
  }).join('');
}
function paperKey2(ev) { if (ev.key === 'Escape') paperClose2(); }
// 3rd paper picker - the 2nd paper's, on the -3 boxes (same offcut highlight).
function paperOpen3() {
  const list = document.getElementById('paper-list-3');
  if (!list) return;
  list.style.display = 'block';
  paperFilter3();
}
function paperClose3() {
  const list = document.getElementById('paper-list-3');
  if (list) list.style.display = 'none';
  paperClearUnchosenText('paper-search-3', 'f-inventory-item-3');
}
function paperFilter3() {
  const input = document.getElementById('paper-search-3');
  const list  = document.getElementById('paper-list-3');
  if (!input || !list) return;
  if (paperDropStaleChoice('paper-search-3', 'f-inventory-item-3')) refreshThirdPaperWarning();
  const q = (input.value || '').toLowerCase().trim();
  const filtered = inventory.filter(it => paperPickerHit(it, q));
  const oqHtml = oqPickerRowsHtml(q, 'paperSelect3');
  if (!filtered.length) {
    list.innerHTML = oqHtml || '<div class="combo-empty">No matching paper found</div>';
    return;
  }
  const order  = [];
  const groups = new Map();
  for (const it of filtered) {
    const k = paperGroupKey(it);
    if (!groups.has(k)) { groups.set(k, []); order.push(k); }
    groups.get(k).push(it);
  }
  const primaryId3 = parseInt((document.getElementById('f-inventory-item')||{}).value, 10);
  const primaryItem3 = Number.isFinite(primaryId3) ? inventoryAll.find(x => x.id === primaryId3) : null;
  const wantedSizes3 = new Set();
  if (primaryItem3 && primaryItem3.size) wantedSizes3.add(primaryItem3.size.toLowerCase());
  const cutRaw3 = ((document.getElementById('f-cutting-size')||{}).value || '').split('/')[0];
  if (cutRaw3 && cutRaw3.trim()) wantedSizes3.add(cutRaw3.trim().toLowerCase());
  order.sort((a, b) => offcutGroupFits(groups.get(b), wantedSizes3, primaryItem3) - offcutGroupFits(groups.get(a), wantedSizes3, primaryItem3));
  list.innerHTML = oqHtml + order.map(k => {
    const items = groups.get(k);
    const rep = [...items].sort((a, b) => (b.current_balance || 0) - (a.current_balance || 0))[0];
    const totalSheets = items.reduce((a, x) => a + (x.current_balance || 0), 0);
    const cls = totalSheets <= 0 ? 'combo-item out' : 'combo-item';
    const paperMatches3 = primaryItem3
      ? ((rep.paper_type || '') === (primaryItem3.paper_type || '') && String(rep.gsm || '') === String(primaryItem3.gsm || ''))
      : true;
    const isMatchingOffcut3 = paperMatches3 && offcutGroupFits(items, wantedSizes3, null);
    const offcutBg = '';   // store offcut: no shade, OFFCUT in blue (owner, 2026-12-15)
    const offcutTag = isPattiItem(rep) ? PATTI_TAG_HTML : (rep.is_offcut || items.some(x => x.offcut_tagged)) ? '<span style="display:inline-block;background:#cffafe;color:#155e75;box-shadow:inset 0 0 0 1px #67e8f9;font-size:9px;padding:1px 5px;border-radius:6px;margin-left:6px;font-weight:700;">OFFCUT</span>' : '';
    return `<div class="${cls}" style="${offcutBg}" onclick="paperSelect3(${rep.id})">
      <span>${paperGroupLabelHtml(rep)}${offcutTag}</span>
      <span class="combo-bal">${totalSheets.toLocaleString()} sheets</span>
    </div>`;
  }).join('');
}
function paperKey3(ev) { if (ev.key === 'Escape') paperClose3(); }
function paperSelect3(itemId) {
  setTimeout(renderCutPreview, 0);
  const it = inventoryAll.find(x => x.id === itemId);
  if (!it) return;
  oqFromSet('-3', null);
  const search = document.getElementById('paper-search-3');
  const hidden = document.getElementById('f-inventory-item-3');
  if (search) search.value = paperGroupLabel(it);
  if (hidden) hidden.value = String(itemId);
  paperClose3();
  refreshThirdPaperWarning();
  // Its packet size may differ from the placeholder's - re-derive its sheets.
  jobThirdPacketsEdited();
}
function paperSelect2(itemId) {
  setTimeout(renderCutPreview, 0);
  const it = inventoryAll.find(x => x.id === itemId);
  if (!it) return;
  oqFromSet('-2', null);
  const search = document.getElementById('paper-search-2');
  const hidden = document.getElementById('f-inventory-item-2');
  if (search) search.value = paperGroupLabel(it);
  if (hidden) hidden.value = String(itemId);
  paperClose2();
  refreshSecondPaperWarning();
}
function paperOpen() {
  const list = document.getElementById('paper-list');
  if (!list) return;
  list.style.display = 'block';
  paperFilter();
}
function paperClose() {
  const list = document.getElementById('paper-list');
  if (list) list.style.display = 'none';
  paperClearUnchosenText('paper-search', 'f-inventory-item');
}
function paperFilter() {
  const input = document.getElementById('paper-search');
  const list  = document.getElementById('paper-list');
  if (!input || !list) return;
  if (paperDropStaleChoice('paper-search', 'f-inventory-item')) updateStockHint();
  const q = (input.value || '').toLowerCase().trim();
  // Filter first — brand is intentionally searchable (some PMs still
  // hunt by brand when they know they've ordered from a specific one),
  // but the RESULT is grouped so the picker only shows the paper GROUP.
  const filtered = inventory.filter(it => paperPickerHit(it, q));
  const oqHtml = oqPickerRowsHtml(q, 'paperSelect');
  if (!filtered.length) {
    list.innerHTML = oqHtml || '<div class="combo-empty">No matching paper found</div>';
    return;
  }
  // Bucket the filtered items by group, then render one row per group.
  const order  = [];
  const groups = new Map();
  for (const it of filtered) {
    const k = paperGroupKey(it);
    if (!groups.has(k)) { groups.set(k, []); order.push(k); }
    groups.get(k).push(it);
  }
  // Compute which sizes count as "matching" for this picker's context —
  // an offcut whose size matches the job's cutting size OR the primary
  // paper's size gets a lemon-yellow highlight. Anything else stays
  // plain so the PM can spot the reusable leftover at a glance instead
  // of trying to eyeball every OFFCUT pill on the list.
  const wantedSizesPrimary = (() => {
    const s = new Set();
    // Normalize to lowercase — cutting size may be typed as "20X15"
    // while inventory items are stored as "20x15" (case-insensitive
    // comparison so a capital X match still highlights).
    const sizeRaw = ((document.getElementById('f-size')||{}).value || '').split('/')[0];
    if (sizeRaw && sizeRaw.trim()) s.add(sizeRaw.trim().toLowerCase());
    const cutRaw = ((document.getElementById('f-cutting-size')||{}).value || '').split('/')[0];
    if (cutRaw && cutRaw.trim()) s.add(cutRaw.trim().toLowerCase());
    // Also parse the search box itself — PM often types the size they
    // want to find (e.g. "20x30 210") before touching the Size/Cutting
    // fields. Any NNNxNNN token in the query counts as a wanted size,
    // so a matching offcut lights up while the PM is still searching.
    const q = (input.value || '').toLowerCase();
    const sizeMatches = q.match(/\d+\s*x\s*\d+/g) || [];
    sizeMatches.forEach(m => s.add(m.replace(/\s+/g, '')));
    return s;
  })();
  order.sort((a, b) => offcutGroupFits(groups.get(b), wantedSizesPrimary, null) - offcutGroupFits(groups.get(a), wantedSizesPrimary, null));
  list.innerHTML = oqHtml + order.map(k => {
    const items = groups.get(k);
    // Representative: the item with the highest balance in this group.
    // If they're all zero we still pick the first — the row's rendered
    // "out of stock" state comes from the pooled total, not the rep.
    const rep = [...items].sort((a, b) => (b.current_balance || 0) - (a.current_balance || 0))[0];
    const totalSheets = items.reduce((a, x) => a + (x.current_balance || 0), 0);
    const cls = totalSheets <= 0 ? 'combo-item out' : 'combo-item';
    const brandNote = items.length > 1
      ? `<span class="combo-group-tag" style="margin-left:6px;">${items.length} brands · picked by store keeper</span>`
      : '';
    // Offcut rows always get the OFFCUT pill. The lemon-yellow shade
    // only lights up when the offcut's size matches the size or cutting
    // size in the form — non-matching offcuts stay plain so highlight
    // means "this is a reusable leftover of the paper you're setting up".
    const isMatchingOffcut = offcutGroupFits(items, wantedSizesPrimary, null);
    const offcutBg = '';   // store offcut: no shade, OFFCUT in blue (owner, 2026-12-15)
    const offcutTag = isPattiItem(rep) ? PATTI_TAG_HTML : (rep.is_offcut || items.some(x => x.offcut_tagged)) ? '<span style="display:inline-block;background:#cffafe;color:#155e75;box-shadow:inset 0 0 0 1px #67e8f9;font-size:9px;padding:1px 5px;border-radius:6px;margin-left:6px;font-weight:700;">OFFCUT</span>' : '';
    return `<div class="${cls}" style="${offcutBg}" onclick="paperSelect(${rep.id})">
      <span>${paperGroupLabelHtml(rep)}${offcutTag}${brandNote}</span>
      <span class="combo-bal">${totalSheets.toLocaleString()} sheets</span>
    </div>`;
  }).join('');
}
function paperSelect(itemId) {
  const it = inventoryAll.find(x => x.id === itemId);
  if (!it) return;
  oqFromSet('', null);
  const search = document.getElementById('paper-search');
  const hidden = document.getElementById('f-inventory-item');
  // Show the group label (no brand) in the picker text field so the PM
  // sees exactly what's on the job. Behind the scenes we store the
  // representative item id — the store keeper picks the actual brand
  // at Issue Stock time.
  if (search) search.value = paperGroupLabel(it);
  if (hidden) {
    // Balance stored on the hidden input is the GROUP total, so
    // updateStockHint reads a pooled figure.
    const total = paperGroupMembers(it).reduce((a, x) => a + (x.current_balance || 0), 0);
    hidden.value = String(itemId);
    hidden.dataset.balance = String(total);
  }
  // Auto-populate Size / GSM (top field) from the inventory item.
  const sizeField = document.getElementById('f-size');
  if (sizeField && (it.size || it.gsm)) {
    sizeField.value = `${it.size || ''}${it.size && it.gsm ? ' / ' : ''}${it.gsm ? it.gsm + 'gsm' : ''}`;
  }
  paperClose();
  updateStockHint();
  // Paper selection unlocks packet-size for the one-way auto-fill:
  //   packets = sheets ÷ (packetSize × cut_pieces)
  // Refresh Packets in case Sheets/Cut were filled before paper was picked.
  jobPacketsSync();
}

// Auto-compute Unit Carton Qty from Sheets × UPS.
// Sheets Qty is the WORKING/post-cut sheet count (already accounts for the
// cut multiplier), so we don't multiply by pieces here. UPS = units per
// working sheet. Triggered whenever UPS or Sheets Qty changes.
// ── 2nd-paper packets/sheets split (Job Card form) ───────────────
// When a 2nd paper is set, Sheets Qty and Quantity of Packets each show
// as "primary + secondary". f-sheets / f-packets hold the PRIMARY; the
// f-sheets-2 / f-packets-2 boxes hold the secondary; the stored TOTAL is
// their sum. These helpers keep the two sides consistent and apply the
// pending-vs-issued rule when the secondary is edited.
function jobSecondPaperActive() {
  const span = document.getElementById('packets-plus-sec');
  return !!(span && span.style.display !== 'none');
}
function jobFormPs() {
  const itemEl = document.getElementById('f-inventory-item');
  const it = itemEl ? inventoryAll.find(x => x.id === parseInt(itemEl.value, 10)) : null;
  const ps = it ? packetSize(it.paper_type) : 100;
  const cutEl = document.getElementById('f-sheet-cut');
  const cutStr = (cutEl && cutEl.value) || '1/1';
  const cutPieces = parseInt(cutStr.split('/')[1], 10) || 1;
  return ps * cutPieces;
}
// The main paper's packets for N of its sheets - its own packet size and cut.
// null when no main paper is picked or there are no sheets to go by.
function jobMainPacketsForSheets(sheets) {
  const it = inventoryAll.find(x => x.id === parseInt((document.getElementById('f-inventory-item')||{}).value, 10));
  const per = it ? packetSize(it.paper_type) * (parseInt(String((document.getElementById('f-sheet-cut')||{}).value || '1/1').split('/')[1], 10) || 1) : 0;
  return (per > 0 && sheets > 0) ? +(sheets / per).toFixed(2) : null;
}
// 3rd paper on (owner, 2026-10-21): only ever beside a 2nd paper.
function jobThirdPaperActive() {
  const span = document.getElementById('packets-plus-third');
  return !!(span && span.style.display !== 'none') && jobSecondPaperActive();
}
function jobFormTotalSheets() {
  const p = parseFloat((document.getElementById('f-sheets')||{}).value) || 0;
  const s = jobSecondPaperActive() ? (parseFloat((document.getElementById('f-sheets-2')||{}).value) || 0) : 0;
  const t = jobThirdPaperActive() ? (parseFloat((document.getElementById('f-sheets-3')||{}).value) || 0) : 0;
  return p + s + t;
}
function jobFormTotalPackets() {
  const p = parseFloat((document.getElementById('f-packets')||{}).value) || 0;
  const s = jobSecondPaperActive() ? (parseFloat((document.getElementById('f-packets-2')||{}).value) || 0) : 0;
  const t = jobThirdPaperActive() ? (parseFloat((document.getElementById('f-packets-3')||{}).value) || 0) : 0;
  return +(p + s + t).toFixed(2);
}
// Primary packets edited by hand — in pending mode, re-lock the total so a
// later secondary edit subtracts from the NEW total the user just set.
// Pending job with a 2nd paper: the packets total the 2nd paper is taken out
// of follows the main paper's boxes. Typing main Sheets rewrites main Packets
// (jobPacketsSync) - without this the total stayed at the old value and a
// later 2nd-paper edit split packets and sheets differently (2026-10-16).
function jobRelockPacketsTotal() {
  const wrap = document.getElementById('f-packets-wrap');
  if (wrap && wrap.dataset.mode === 'pending' && jobSecondPaperActive()) {
    wrap.dataset.lockTotal = String(jobFormTotalPackets());
  }
}
function jobPrimaryPacketsEdited() {
  // Packets -> Sheets for the main paper too (owner, 2026-10-16: typing
  // packets left Sheets as it was; the 2nd paper's pair was already linked).
  // Sheets = packets x packet size x cut pieces - the reverse of jobPacketsSync.
  const pkEl = document.getElementById('f-packets');
  const shEl = document.getElementById('f-sheets');
  const itemId = parseInt((document.getElementById('f-inventory-item') || {}).value, 10);
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  if (pkEl && shEl && it) {
    const pk = parseFloat(pkEl.value);
    const cutPieces = parseInt(String((document.getElementById('f-sheet-cut') || {}).value || '1/1').split('/')[1], 10) || 1;
    if (Number.isFinite(pk) && pk > 0) shEl.value = String(Math.round(pk * packetSize(it.paper_type) * cutPieces));
    else if (String(pkEl.value).trim() === '') shEl.value = '';
  }
  jobRelockPacketsTotal();
  jobSheetsPrimaryEdited();   // keeps the Sheets total in step too
  jobCartonQtySync();
  updateStockHint();
}
// Primary sheets edited by hand — re-lock the sheets total (pending mode).
function jobSheetsPrimaryEdited() {
  const wrap = document.getElementById('f-sheets-wrap');
  if (wrap && wrap.dataset.mode === 'pending' && jobSecondPaperActive()) {
    wrap.dataset.lockTotal = String(jobFormTotalSheets());
  }
}
// Secondary PACKETS edited — mirror to secondary sheets, and apply the mode:
//   pending  → hold the total fixed, so primary shrinks (10 → 5+5).
//   issued   → primary stays locked, total grows (10 → 10+5).
// Pieces per sheet for the 2nd paper: the form's own picker while the card is
// open, else whatever was saved on it. Falls back to 1/1, never to the main
// paper's cut - the two papers are cut independently.
// Sheets per packet of the 2nd paper itself (its own paper type), with NO
// cut - the 2nd paper's own cut is applied by the caller (owner, 2026-10-13:
// 28 packets of a 1/1 offcut read 5,600 sheets because the main paper's 1/2
// cut was folded in through jobFormPs()).
function secondaryPacketSheets(j) {
  const el = document.getElementById('f-inventory-item-2');
  const id = parseInt((el && el.value) || (j && j.particulars && j.particulars.secondary_paper && j.particulars.secondary_paper.inventory_item_id), 10);
  const it2 = Number.isFinite(id) ? inventoryAll.find(x => x.id === id) : null;
  if (it2) return packetSize(it2.paper_type);
  const mainEl = document.getElementById('f-inventory-item');
  const it1 = mainEl ? inventoryAll.find(x => x.id === parseInt(mainEl.value, 10)) : (j && j.inventory_item_id ? inventoryAll.find(x => x.id === j.inventory_item_id) : null);
  return it1 ? packetSize(it1.paper_type) : 100;
}
function secondaryCutPieces(j) {
  const el = document.getElementById('f-sheet-cut-2');
  const raw = (el && el.value)
    || (j && j.particulars && j.particulars.secondary_paper && j.particulars.secondary_paper.sheet_cut)
    || '1/1';
  return parseInt(String(raw).split('/')[1], 10) || 1;
}
// Changing the 2nd paper's cut re-derives its sheets from its packets, the
// same way the main paper's picker does.
function jobSecondaryCutChanged() {
  jobSecondaryPacketsEdited();
}
// fromSheets: called while the 2nd paper's Sheets box is being typed in -
// keep what is typed there. Rewriting it from the 2-decimal packets turned
// "7" into 8 (7 / 200 = 0.04 packets -> 8 sheets), so 700 could never be
// typed (owner, 2026-10-16).
function jobSecondaryPacketsEdited(fromSheets) {
  const ps = secondaryPacketSheets() * secondaryCutPieces();
  const secPk = parseFloat((document.getElementById('f-packets-2')||{}).value) || 0;
  const sh2 = document.getElementById('f-sheets-2');
  let secSh;
  if (fromSheets) {
    secSh = Math.round(parseFloat((sh2 || {}).value) || 0);
  } else {
    secSh = secPk > 0 ? Math.round(secPk * ps) : 0;
    if (sh2) sh2.value = secSh > 0 ? String(secSh) : '';
  }
  const pwrap = document.getElementById('f-packets-wrap');
  const swrap = document.getElementById('f-sheets-wrap');
  if (pwrap && pwrap.dataset.mode === 'pending') {
    // The 3rd paper's share stays out of the main paper too.
    const t3 = document.getElementById('packets-plus-third');
    const t3on = !!(t3 && t3.style.display !== 'none');
    const thirdPk = t3on ? (parseFloat((document.getElementById('f-packets-3')||{}).value) || 0) : 0;
    const thirdSh = t3on ? Math.round(parseFloat((document.getElementById('f-sheets-3')||{}).value) || 0) : 0;
    const lockPk = parseFloat(pwrap.dataset.lockTotal);
    const primPkEl = document.getElementById('f-packets');
    const lockSh = swrap ? parseFloat(swrap.dataset.lockTotal) : NaN;
    const primShEl = document.getElementById('f-sheets');
    // The sheets are what the job needs: they stay fixed, the main paper's
    // sheets are the rest, and its packets follow from them at ITS packet
    // size and cut (owner, 2026-10-21 - E-1084: 7,000 sheets at 1/2 with a
    // 1/1 offcut 2nd paper of 43 packets went to 35 - 43 = 0 main packets;
    // it is 2,700 sheets = 13.5 packets). No sheets to go by -> packets as before.
    const mainIt = inventoryAll.find(x => x.id === parseInt((document.getElementById('f-inventory-item')||{}).value, 10));
    const mainPer = mainIt ? packetSize(mainIt.paper_type) * (parseInt(String((document.getElementById('f-sheet-cut')||{}).value || '1/1').split('/')[1], 10) || 1) : 0;
    if (primShEl && Number.isFinite(lockSh) && lockSh > 0) {
      const mainSh = Math.max(0, lockSh - secSh - thirdSh);
      primShEl.value = String(mainSh);
      if (primPkEl && mainPer > 0) primPkEl.value = String(+(mainSh / mainPer).toFixed(2));
      else if (primPkEl && Number.isFinite(lockPk)) primPkEl.value = String(Math.max(0, +(lockPk - secPk - thirdPk).toFixed(2)));
    } else if (primPkEl && Number.isFinite(lockPk)) {
      primPkEl.value = String(Math.max(0, +(lockPk - secPk - thirdPk).toFixed(2)));
    }
  }
  jobCartonQtySync();
  updateStockHint();
}
// Secondary SHEETS edited — back-compute secondary packets, then run the
// same mode logic via the packets handler.
function jobSecondarySheetsEdited() {
  const ps = secondaryPacketSheets() * secondaryCutPieces();
  const secSh = parseFloat((document.getElementById('f-sheets-2')||{}).value) || 0;
  const pk2 = document.getElementById('f-packets-2');
  if (pk2) pk2.value = (secSh > 0 && ps > 0) ? String(+(secSh / ps).toFixed(2)) : '';
  jobSecondaryPacketsEdited(true);
}
// ── 3rd paper (owner, 2026-10-21) - the 2nd paper's twins ──
// Sheets per packet of the 3rd paper itself (its own paper type), no cut.
function thirdPacketSheets(j) {
  const el = document.getElementById('f-inventory-item-3');
  const id = parseInt((el && el.value) || (j && j.particulars && j.particulars.third_paper && j.particulars.third_paper.inventory_item_id), 10);
  const it3 = Number.isFinite(id) ? inventoryAll.find(x => x.id === id) : null;
  if (it3) return packetSize(it3.paper_type);
  const mainEl = document.getElementById('f-inventory-item');
  const it1 = mainEl ? inventoryAll.find(x => x.id === parseInt(mainEl.value, 10)) : (j && j.inventory_item_id ? inventoryAll.find(x => x.id === j.inventory_item_id) : null);
  return it1 ? packetSize(it1.paper_type) : 100;
}
function thirdCutPieces(j) {
  const el = document.getElementById('f-sheet-cut-3');
  const raw = (el && el.value)
    || (j && j.particulars && j.particulars.third_paper && j.particulars.third_paper.sheet_cut)
    || '1/1';
  return parseInt(String(raw).split('/')[1], 10) || 1;
}
function jobThirdCutChanged() {
  jobThirdPacketsEdited();
}
// Same modes as the 2nd paper: pending -> the total holds and the main paper
// shrinks (total less the 2nd and the 3rd); issued -> the total grows.
function jobThirdPacketsEdited(fromSheets) {
  const ps = thirdPacketSheets() * thirdCutPieces();
  const thirdPk = parseFloat((document.getElementById('f-packets-3')||{}).value) || 0;
  const sh3 = document.getElementById('f-sheets-3');
  let thirdSh;
  if (fromSheets) {
    thirdSh = Math.round(parseFloat((sh3 || {}).value) || 0);
  } else {
    thirdSh = thirdPk > 0 ? Math.round(thirdPk * ps) : 0;
    if (sh3) sh3.value = thirdSh > 0 ? String(thirdSh) : '';
  }
  const pwrap = document.getElementById('f-packets-wrap');
  const swrap = document.getElementById('f-sheets-wrap');
  if (pwrap && pwrap.dataset.mode === 'pending') {
    const secPk = parseFloat((document.getElementById('f-packets-2')||{}).value) || 0;
    const secSh = Math.round(parseFloat((document.getElementById('f-sheets-2')||{}).value) || 0);
    const lockPk = parseFloat(pwrap.dataset.lockTotal);
    const primPkEl = document.getElementById('f-packets');
    const lockSh = swrap ? parseFloat(swrap.dataset.lockTotal) : NaN;
    const primShEl = document.getElementById('f-sheets');
    // The sheets are what the job needs: they stay fixed, the main paper's
    // sheets are the rest, and its packets follow from them at ITS packet
    // size and cut (owner, 2026-10-21 - E-1084: 7,000 sheets at 1/2 with a
    // 1/1 offcut 2nd paper of 43 packets went to 35 - 43 = 0 main packets;
    // it is 2,700 sheets = 13.5 packets). No sheets to go by -> packets as before.
    const mainIt = inventoryAll.find(x => x.id === parseInt((document.getElementById('f-inventory-item')||{}).value, 10));
    const mainPer = mainIt ? packetSize(mainIt.paper_type) * (parseInt(String((document.getElementById('f-sheet-cut')||{}).value || '1/1').split('/')[1], 10) || 1) : 0;
    if (primShEl && Number.isFinite(lockSh) && lockSh > 0) {
      const mainSh = Math.max(0, lockSh - secSh - thirdSh);
      primShEl.value = String(mainSh);
      if (primPkEl && mainPer > 0) primPkEl.value = String(+(mainSh / mainPer).toFixed(2));
      else if (primPkEl && Number.isFinite(lockPk)) primPkEl.value = String(Math.max(0, +(lockPk - secPk - thirdPk).toFixed(2)));
    } else if (primPkEl && Number.isFinite(lockPk)) {
      primPkEl.value = String(Math.max(0, +(lockPk - secPk - thirdPk).toFixed(2)));
    }
  }
  jobCartonQtySync();
  updateStockHint();
}
function jobThirdSheetsEdited() {
  const ps = thirdPacketSheets() * thirdCutPieces();
  const thirdSh = parseFloat((document.getElementById('f-sheets-3')||{}).value) || 0;
  const pk3 = document.getElementById('f-packets-3');
  if (pk3) pk3.value = (thirdSh > 0 && ps > 0) ? String(+(thirdSh / ps).toFixed(2)) : '';
  jobThirdPacketsEdited(true);
}
function jobCartonQtySync() {
  const upsEl     = document.getElementById('f-ups');
  const ctnEl     = document.getElementById('f-cartonqty');
  if (!upsEl || !ctnEl) return;
  const ups    = parseFloat(upsEl.value);
  // Unit carton uses the TOTAL working sheets (primary + secondary).
  const sheets = jobFormTotalSheets();
  if (!Number.isFinite(ups) || ups <= 0)       return;
  if (!Number.isFinite(sheets) || sheets <= 0) return;
  ctnEl.value = String(Math.round(sheets * ups));
}

// One-way auto-fill of Packets on the Job Card form. Computes from:
//   Sheets Qty (post-cut working sheets)
//   Cut dropdown (1/N → N pieces per raw sheet)
//   Paper type (cards = 100/packet, reams = 500/packet)
//
// Formula:  packets = sheets ÷ (packetSize × cut_pieces)
// Example:  1000 sheets @ 1/2 cut on Cards → 1000 ÷ (100 × 2) = 5 packets
//
// One-way ONLY: typing in the Packets field does NOT push back to Sheets,
// because cut math depends on direction. Triggers fire on Sheets input,
// Cut change, and paper selection.
function jobPacketsSync() {
  const itemEl    = document.getElementById('f-inventory-item');
  const packetsEl = document.getElementById('f-packets');
  const sheetsEl  = document.getElementById('f-sheets');
  const cutEl     = document.getElementById('f-sheet-cut');
  if (!itemEl || !packetsEl || !sheetsEl) return;
  const itemId = parseInt(itemEl.value, 10);
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  if (!it) return; // No paper selected → can't determine packet size, skip.
  const sheets = parseFloat(sheetsEl.value);
  if (!Number.isFinite(sheets) || sheets <= 0) {
    if (sheetsEl.value === '') packetsEl.value = '';
    return;
  }
  const ps = packetSize(it.paper_type);
  const cutStr = (cutEl && cutEl.value) || '1/1';
  const cutPieces = parseInt(cutStr.split('/')[1], 10) || 1;
  const denom = ps * cutPieces;
  if (denom <= 0) return;
  packetsEl.value = +(sheets / denom).toFixed(2);
}
function paperKey(e) {
  if (e.key === 'Escape') { paperClose(); return; }
  if (e.key === 'ArrowDown') {
    // First match shortcut: pressing Down with one filtered item selects it.
    e.preventDefault();
    const first = document.querySelector('#paper-list .combo-item');
    if (first) first.classList.add('highlight');
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    const first = document.querySelector('#paper-list .combo-item');
    if (first) first.click();
  }
}
// Outside-click closer — attached once at init() so it survives modal churn.
document.addEventListener('mousedown', (e) => {
  const combo = document.getElementById('paper-combo');
  if (combo && !combo.contains(e.target)) paperClose();
  // Close any open job-card ⋯ menu when clicking outside it.
  document.querySelectorAll('details.job-more[open]').forEach(d => {
    if (!d.contains(e.target)) d.open = false;
  });
});

// Force-lowercase every input tagged `.lc-input` as the user types. The
// server also lowercases on save (belt + braces) so an old browser or
// programmatic value-set can't sneak a capital in. Cursor is preserved so
// mid-word edits don't jump to the end.
// Tablets (owner, 2026-12-03: "the keyboard is getting glitches, can't type continuously"): rewriting the box while
// the keyboard is still building a word (its suggestion / auto-capital) broke the word - so nothing is rewritten
// mid-word: it is lowercased when the word is done (compositionend) or the box is left; the keyboard's auto-capital is
// turned off on these boxes, and they show lowercase as typed.
function lcInputLower(el) {
  const v = el.value || '';
  const low = v.toLowerCase();
  if (v === low) return;
  const pos = el.selectionStart;
  el.value = low;
  if (document.activeElement === el) { try { el.setSelectionRange(pos, pos); } catch {} }
}
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!el || !el.classList || !el.classList.contains('lc-input')) return;
  if (e.isComposing || el._lcComposing) return;
  lcInputLower(el);
});
document.addEventListener('compositionstart', (e) => { const el = e.target; if (el && el.classList && el.classList.contains('lc-input')) el._lcComposing = true; });
document.addEventListener('compositionend', (e) => { const el = e.target; if (el && el.classList && el.classList.contains('lc-input')) { el._lcComposing = false; setTimeout(() => { if (!el._lcComposing) lcInputLower(el); }, 0); } });
document.addEventListener('focusin', (e) => { const el = e.target; if (el && el.classList && el.classList.contains('lc-input')) { el.setAttribute('autocapitalize', 'off'); el.setAttribute('autocorrect', 'off'); } });
document.addEventListener('focusout', (e) => { const el = e.target; if (el && el.classList && el.classList.contains('lc-input')) { el._lcComposing = false; lcInputLower(el); } }, true);

// Pre-save stock check — fires before POST/PUT. Returns true if okay to proceed,
// false if the user chose to cancel after seeing the negative-stock warning.
// Compares in packets (the unit the store keeper actually issues) so a job
// that consumes N cut sheets from a 1/2-cut parent uses N/2 raw sheets, then
// N/(2·packetSize) packets. Also nets out other pending jobs on the same
// paper group so simultaneous demand shows up. Mirrors updateStockHint().
async function checkStockBeforeSave(data) {
  if (!data.inventory_item_id) return true;
  // Offcut from the queue is issued on save - it is not in stock yet, so no "short" warning.
  if (_oqPlan && _oqPlan.source === 'primary' && _oqPlan.jobId === (parseInt((document.getElementById('f-editing-id') || {}).value, 10) || 0)) return true;
  const sheets = parseInt(data.sheets, 10) || 0;
  if (sheets <= 0) return true;
  const item = inventoryAll.find(i => i.id === data.inventory_item_id);
  if (!item) return true;
  const groupBalance = paperGroupMembers(item).reduce((a, x) => a + (x.current_balance || 0), 0);
  const ps = packetSize(item.paper_type);
  const unit = packetUnitLabel(item.paper_type);
  const cutStr = (document.getElementById('f-sheet-cut') || {}).value || '1/1';
  const cutPieces = parseInt(cutStr.split('/')[1], 10) || 1;
  const rawNeed = sheets / cutPieces;
  // Fractional packets — matches updateStockHint / split-issuance popup
  // so 0.73 shows as 0.73, not rounded up to 1.
  const fracPkts = n => Number.isInteger(n) ? n : +(+n).toFixed(2);
  const neededPkts = fracPkts(rawNeed / ps);
  const availPkts = fracPkts(groupBalance / ps);
  // Other jobs already on the same paper group but not yet issued (or
  // partially issued) — same math updateStockHint uses.
  const editingId = parseInt((document.getElementById('f-editing-id') || {}).value, 10) || 0;
  const key = paperGroupKey(item);
  let otherPendingSheets = 0;
  (jobs || []).forEach(j => {
    if (j.id === editingId) return;
    if (!j.inventory_item_id) return;
    if (j.issuance_status === 'issued' && !isPartialIssuance(j)) return;
    const jIt = inventoryAll.find(x => x.id === j.inventory_item_id);
    if (jIt && paperGroupKey(jIt) === key) otherPendingSheets += jobDeductionSheetsClient(j);
  });
  const afterPkts = fracPkts((groupBalance - rawNeed - otherPendingSheets) / ps);
  // Only warn when it would actually go negative — hitting exactly 0 is fine.
  if (afterPkts >= 0) return true;
  return confirmDialog({
    title: `Insufficient stock for ${item.paper_type}`,
    message: `Available: ${availPkts.toLocaleString()} ${unit}\nNeeded: ${neededPkts.toLocaleString()} ${unit}\nBalance after: ${afterPkts.toLocaleString()} ${unit}`,
    danger: true,
    confirmText: 'Proceed anyway',
  });
}

// template / from: the card drawn again from a product's latest job card, once its name is picked (newCardFromProduct).
function openAdd(template, from) {
  _editingJobId = null;
  window._poPendingEntryId = null;   // set again by the PO Register's Make Job Card, after this
  // Fresh New Job entry — clear any stale group-join intent left by a
  // previously-cancelled "Duplicate into group" flow, so this unrelated
  // job doesn't silently PATCH itself into that group on save.
  _pendingGroupName = null;
  // Reclaimed number (Job Number Register → Reuse). Shown on the card so
  // nobody fills one in believing it will get the next number in sequence.
  const reuseBanner = _pendingJobNumber
    ? `<div style="background:rgba(22,101,52,0.10);border:1px solid #166534;color:#166534;border-radius:var(--radius);padding:8px 12px;margin-bottom:10px;font-size:13px;font-weight:600;text-align:center;">
         This job card will be numbered <b>E-${_pendingJobNumber}</b> — a number that was issued but never used.
       </div>`
    : '';
  const fromNote = from ? ` <span style="font-size:12px;color:var(--text2);text-transform:none;letter-spacing:normal;font-weight:400;">· with the details of its product's latest job card E-${from.id}</span>` : '';
  openModal(`<div class="modal modal-card" data-new-card="1" data-filled-from="${from ? esc(from.key) : ''}" onclick="event.stopPropagation()">
    <h2 style="text-align:center;letter-spacing:1px;">NEW JOB CARD${fromNote}</h2>
    ${reuseBanner}
    ${jobForm(template || {})}
    <div class="modal-actions">
      <button class="btn" onclick="_pendingJobNumber = null; closeModal();">Cancel</button>
      <button class="btn btn-primary" onclick="saveAdd()">Create &amp; Print</button>
    </div>
  </div>`);
  updateStockHint();
  if (typeof updateStockHint2 === 'function') updateStockHint2();
  if (typeof updateStockHint3 === 'function') updateStockHint3();
  renderCutPreview();
  initSpecialsEditor();
  // A saved product's name fills its company, code, colours and UPS (owner, 2026-11-23).
  const fName = document.getElementById('f-name');
  if (fName) {
    fName.addEventListener('change', productAutofillJob);
    // A name picked from the list fills the card at once, not only when the box is left. Typing does not (a name
    // half typed can be another product's whole name).
    fName.addEventListener('input', e => { if (e.inputType === 'insertReplacementText' || e.inputType === undefined) productAutofillJob(); });
  }
  if (template) {
    // The product's Approval / Shade Card as they are now (another job card may have changed them).
    const card = document.getElementById('p-ctp-amma');
    refreshProductChecks().then(() => { if (card && card.isConnected) jobChecksFollowType(); });
  } else refreshProductChecks();   // the products' Approval / Shade Card as they are now, for the name typed
}
// A product picked on a New Job card (owner, 2026-12-25: "when I select the product in a new job it should get that
// product's whole data on the job card, so that nothing goes missing"): the card is drawn again like Duplicate, from
// the product's latest job card (of the company typed, else any) with the product's saved details over it. What the
// PM already wrote for this order stays: P.O. No., P.O. Qty, dates, batch, MRP, notes, priority, the ticks at the top,
// and a company / code typed by hand.
function newCardFromProduct(src, key) {
  const g = id => document.getElementById(id);
  const val = id => String((g(id) || {}).value || '').trim();
  const modal = g('f-name') && g('f-name').closest('.modal');
  const refill = !!(modal && modal.dataset.filledFrom);   // drawn from another product before: its company / code are not the PM's
  const template = jobTemplateFrom(src, false, key);
  template.name = val('f-name');
  const KEEP = { ref: 'f-ref', qty: 'f-qty', deadline: 'f-deadline', dateissued: 'f-dateissued', notes: 'f-notes', bno: 'f-bno', mfgdate: 'f-mfgdate', expdate: 'f-expdate', mrp: 'f-mrp', cartonqty: 'f-cartonqty' };
  if (!refill) Object.assign(KEEP, { client: 'f-client', jobcode: 'f-jobcode' });
  for (const [k, id] of Object.entries(KEEP)) { const x = val(id); if (x) template[k] = x; }
  template.priority = val('f-priority') || template.priority;
  template.client_visible = !!(g('f-client-visible') || {}).checked;
  template.is_shade_card = !!(g('f-is-shade-card') || {}).checked;
  const typeWas = jobTypeTicksOnCard() ? jobTypeFromForm() : '';
  template.job_type = template.is_shade_card ? '' : 'repeat';
  // Not this product's group, not its stock group: a new card joins none by itself.
  template.group_job_id = null; template.stock_group_name = null; template.stock_group_visible = false;
  const reuse = _pendingJobNumber;
  openAdd(template, { id: src.id, key });
  _pendingJobNumber = reuse;
  if (typeWas === 'design_change') { jobTypeSetTicks('design_change'); jobChecksFollowType(); }
  notify(`Filled from the product's latest job card E-${src.id} - check the order's own boxes (P.O., quantity, batch)`);
}

// Given a source job code like "SA-2026-001" or "10400", figure out the next
// free code in the same family. Strategy:
//   - Split source into a non-digit prefix + trailing digits (e.g. "SA-2026-" + "001")
//   - "Same family" = same prefix AND same digit width. This is the key
//     constraint — without the width check, a 5-digit code like "10400" gets
//     lumped together with a 10-digit barcode-style code like "4000007856"
//     (both have empty prefix + pure digits), producing absurd next codes
//   - Take max of those, add 1; pad back to the source width
//   - If nothing else in the family yet (this is the first), fall back to
//     source_number + 1 so the sequence still moves forward
// Returns '' (let the user type one) if the source code doesn't end in digits.
function nextJobCodeFromTemplate(sourceCode) {
  if (!sourceCode) return '';
  const m = String(sourceCode).match(/^(.*?)(\d+)$/);
  if (!m) return '';
  const prefix     = m[1];
  const padWidth   = m[2].length;
  const sourceNum  = parseInt(m[2], 10);
  let maxNum = 0;
  let matched = 0;
  for (const j of jobs) {
    const code = j.jobcode || '';
    if (!code.startsWith(prefix)) continue;
    const tail = code.slice(prefix.length);
    if (!/^\d+$/.test(tail)) continue;     // must be only digits after the prefix
    if (tail.length !== padWidth) continue; // tighten the family by digit width
    const n = parseInt(tail, 10);
    matched++;
    if (n > maxNum) maxNum = n;
  }
  // No siblings in the family yet? Fall back to source + 1 so the sequence
  // still advances instead of restarting at 1.
  const base = matched > 0 ? maxNum : sourceNum;
  const next = base + 1;
  return prefix + String(next).padStart(padWidth, '0');
}

// Duplicate an existing job into a fresh New Job modal. Pre-fills most
// fields from the source so a repeat order is one click + a few edits
// (typically PO No. + Deadline). Original job is untouched.
// An old job duplicated takes the details of its product's latest job card (owner, 2026-12-23: "when pm duplicates even
// the old job still the details of that product will be of the last latest job card"). opts.exact: that job as it is
// (Job Data's Use as template). A shade card is copied as it is.
function openDuplicateJob(id, opts) {
  window._poPendingEntryId = null;   // set again by the PO Register's Make Job Card, after this
  const picked = jobs.find(j => j.id === id);
  if (!picked) { notify('Job not found.'); return; }
  const pKey = productOfName(picked.name).key;
  const asIs = !!(opts && opts.exact) || !!picked.is_shade_card || !pKey;
  // The product's latest card may be an old one, not loaded yet.
  if (!asIs && oldProductWait(picked.name, () => openDuplicateJob(id, opts), 'Check the connection and press Duplicate again.')) return;
  const source = asIs ? picked : (productLatestJob(pKey, { client: picked.client }) || picked);
  const template = jobTemplateFrom(source, asIs, pKey);
  openDuplicateCard(picked, source, template);
}
// The job card a new order starts from: the source job's setup (paper, size, coatings, colours, code ...), with what is
// each order's own cleared, the product's saved details over it, and its Approval / Shade Card. Duplicate, and a New
// Job card when a product is picked in it, both start from this (owner, 2026-12-25: "it should get the product's
// whole data, so nothing goes missing").
function jobTemplateFrom(source, asIs, pKey) {
  // Build the template by SHALLOW-cloning the source and clearing the fields
  // that should never inherit on a repeat. JSON-roundtrip the particulars and
  // coatings so editing the new job doesn't accidentally mutate the original.
  const today = localDateISO();
  // Particulars to carry over on a duplicate — the SETUP fields that live in
  // the top form area (PO Qty → Code). Everything else (the production rows
  // like Printed Sheets, all the waste columns, Delivered Cartons Qty, and
  // free-text Comments) starts blank on the new job — those are filled in
  // afresh when the actual run happens.
  const KEEP_PARTICULARS = ['cutting_size_gsm', 'quantity_of_packets', 'sheet_cut', 'paper_types', 'brand', 'artworks_matter_approval', 'shade_card', 'no_shade_card', 'inside_leaflet', 'e_leaflet', 'plates', 'no_of_colors'];
  const sp = source.particulars || {};
  const newParticulars = {};
  for (const k of KEEP_PARTICULARS) {
    if (sp[k] !== undefined) newParticulars[k] = JSON.parse(JSON.stringify(sp[k]));
  }
  const template = {
    ...source,
    name:           productNameForNewJob(source.name),   // the product's name as set now
    id:             undefined,           // new job, server assigns
    jobcode:        source.jobcode || '',
    ref:            '',                  // P.O. No. — different each order
    deadline:       '',                  // set fresh per order
    delqty:         '',                  // not delivered yet
    notes:          '',                  // special instructions reset
    dateissued:     today,               // today, not the original's date
    stage_index:    0,                   // back to CTP
    stages:         [],                  // no stage history yet
    log:            [],                  // no log entries yet
    issuance_status: 'pending',          // stock needs to be issued again
    created_at:     undefined,           // server fills
    particulars:    newParticulars,
    coatings:       Array.isArray(source.coatings) ? [...source.coatings] : [],
    // Another order of the same product (owner, 2026-12-03): a Repeat - the PM picks Design changed if the artwork
    // changed. The source's design changes and its number in the product stay with the source.
    job_type:       source.is_shade_card ? '' : 'repeat',
    design:         null,
    product_seq:    null,
  };
  if (!asIs) productDetailsOnto(template, source, pKey);
  // Artworks & Matter Approval and Shade Card as saved on the product (owner, 2026-12-25) - a Repeat; ticking Artwork
  // changed on the card unticks them (jobChecksFollowType), Design verifies.
  jobChecksOntoParticulars(template.particulars, productChecksOf(pKey || productOfName(template.name).key));
  return template;
}
function openDuplicateCard(picked, source, template) {
  // Bug 6 fix — if the source sub job belongs to a group entity,
  // carry group_job_id onto the new sub via a hidden input so
  // getFormData() → POST /api/jobs stamps the same group link. Sub
  // jobs duplicated from another sub of the same group now show up
  // under the group tile automatically.
  const groupJobIdInput = picked.group_job_id
    ? `<input type="hidden" id="f-group-job-id" value="${picked.group_job_id}">`
    : '';
  openModal(`<div class="modal modal-card" onclick="event.stopPropagation()">
    <h2 style="text-align:center;letter-spacing:1px;">NEW JOB CARD <span style="font-size:12px;color:var(--text2);text-transform:none;letter-spacing:normal;font-weight:400;">· duplicating E-${picked.id}${picked.jobcode ? ' (' + esc(picked.jobcode) + ')' : ''}${source !== picked ? ` · with the details of its latest job card E-${source.id}` : ''}</span></h2>
    ${groupJobIdInput}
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
  // The product's Approval / Shade Card as they are now (another job card may have changed them): the boxes again.
  const dupForm = document.getElementById('p-ctp-amma');
  refreshProductChecks().then(() => { if (dupForm && dupForm.isConnected) jobChecksFollowType(); });
}

async function saveAdd() {
  const data = getFormData();
  data.name = productNameForNewJob(data.name);   // the product's name as set now (Products tab)
  // New job — never pre-populate the legacy delivered-qty scalar (see
  // getFormData()). It's not delivered yet.
  data.delqty = '';
  if (_pendingJobNumber) data.reuse_number = _pendingJobNumber;
  if (!data.name || !data.client) { await alertDialog({ title: 'Job name and company are required', kind: 'warn' }); return; }
  if (!(await checkStockBeforeSave(data))) return;
  showSaving(true);
  const _t0 = performance.now();
  try {
    // From a PO line: said, so the server does not give it another open line (the page links this one below).
    const newJob = await api('POST', '/api/jobs', window._poPendingEntryId ? { ...data, po_entry_id: window._poPendingEntryId } : data);
    // Made from a PO Register line (owner, 2026-12-14): the job card is that line's.
    if (window._poPendingEntryId && newJob && newJob.id && typeof poLinkNewJob === 'function') {
      const poEntryId = window._poPendingEntryId; window._poPendingEntryId = null;
      poLinkNewJob(poEntryId, newJob.id);
    }
    const _tSaved = performance.now();
    jobs.push(newJob);
    await loadInventory();   // refresh balances after server-side deduction
    const _tStock = performance.now();
    // Auto-assign to group if this job was created via "Create Next Job in Group"
    if (_pendingGroupName) {
      const gn = _pendingGroupName;
      _pendingGroupName = null;
      try {
        const updated = await api('PATCH', `/api/jobs/${newJob.id}/group`, { group_name: gn });
        const ix = jobs.findIndex(x => x.id === newJob.id);
        if (ix >= 0) jobs[ix] = updated;
        notify(`Job created and added to group "${gn}"!`);
      } catch(e) { notify('Job created! (Group assign failed: ' + e.message + ')'); }
    } else {
      // MIL follows the product (owner, 2026-12-24): say so when it went into the product's MIL.
      notify(newJob && newJob.group_job_id ? `Job created - MIL ("${newJob.stock_group_name || ''}")` : 'Job created!');
    }
    _pendingJobNumber = null;
    const _tClose = performance.now();
    closeModal(); render();
    const _tDone = performance.now();
    speedLog('Save new job card E-' + newJob.id, _tDone - _t0, { detail: `server ${((_tSaved - _t0) / 1000).toFixed(1)}s, stock ${((_tStock - _tSaved) / 1000).toFixed(1)}s, redraw ${((_tDone - _tClose) / 1000).toFixed(1)}s` });
    // The register is showing a gap that has just been filled.
    if (document.getElementById('rt-job-numbers') && document.getElementById('rt-job-numbers').style.display !== 'none') openJobNumbers();
    setTimeout(() => printJobCard(newJob.id), 100);
  } catch(e) {
    _pendingGroupName = null;
    _pendingJobNumber = null;   // a refused number must not cling to the next attempt
    notify('Error: ' + e.message);
  }
  showSaving(false);
}

// Read-only view of the job card — same modal style as Edit (lives inside
// the app's normal modal overlay), same layout (jobForm), but disabled via
// pointer-events:none and scaled so the whole card fits the modal height
// with no internal scroll.
function viewJobCard(id) {
  const j = jobs.find(x => x.id === id);
  if (!j) return;
  openModal(`<div class="modal modal-card" onclick="event.stopPropagation()" style="max-width:1200px !important;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);display:flex;flex-direction:column;overflow:hidden;padding:12px 16px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex:0 0 auto;">
      <h2 style="margin:0;font-size:18px;">Job Card #${esc(j.id)}</h2>
      <button class="btn btn-sm" onclick="closeModal()">Close</button>
    </div>
    <div id="view-card-wrap" style="flex:1 1 auto;overflow:hidden;display:flex;align-items:flex-start;justify-content:center;">
      <div id="view-card-scale" style="pointer-events:none;transform-origin:top center;width:100%;flex:0 0 auto;">
        ${jobForm(j)}
      </div>
    </div>
  </div>`);
  const fitCard = () => {
    const wrap = document.getElementById('view-card-wrap');
    const card = document.getElementById('view-card-scale');
    if (!wrap || !card) return;
    card.style.transform = '';
    const wAvail = wrap.clientWidth;
    const hAvail = wrap.clientHeight;
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    if (!cw || !ch) return;
    const scale = Math.min(wAvail / cw, hAvail / ch);
    card.style.transform = `scale(${scale})`;
  };
  setTimeout(fitCard, 30);
  window.addEventListener('resize', fitCard);
}

// Yellow "Record Delivery" shortcut — opens the job's edit modal and
// scrolls the delivery ledger into view + focuses the cartons input,
// so the user is one keystroke away from entering the shipment. The
// small delay lets openEdit's modal mount before we look for the input.
function openEditWithDelivery(id, shade) {
  openEdit(id);
  const grab = (tries = 0) => {
    const el = (shade && document.getElementById('shade-copies')) || document.getElementById('deliv-cartons');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => { try { el.focus(); } catch(_) {} }, 250);
    } else if (tries < 20) {
      setTimeout(() => grab(tries + 1), 60);
    }
  };
  setTimeout(() => grab(), 120);
}

function lockTickKeepColour(el) {
  el.classList.add('tick-locked');
  el.tabIndex = -1;
  el.setAttribute('aria-disabled', 'true');
  el.addEventListener('click', e => e.preventDefault());   // keeps its ticked / unticked state
}
// Manager station flow: lock every field on the job card modal EXCEPT the
// Machine dropdown and the Particulars table. Same allowlist-walk pattern
// as lockJobCardExceptAdjustFields() above (see its comment for why a
// MutationObserver is needed — Special Colors etc. inject rows after the
// modal opens). Kept as its own function/observer rather than reusing the
// adjust one since the allowlist and trigger condition are different.
let _mgrLockObserver = null;
function lockJobCardExceptMachineAndParticulars() {
  const root = document.querySelector('.job-edit-modal');
  if (!root) return;
  const isAllowedField = el => {
    if (el.closest('table.jc-part:not(.jc-specs):not(.jc-ctp-table)')) return true;
    if (el.id === 'f-machine') return true;
    // Deliveries section — shade-card delivery goes through the
    // PIN-verified manager-deliver endpoint (see deliveriesSection's
    // managerMode branch / recordDeliveryManager), so its inputs and
    // "+ Record Delivery" button must stay live even though everything
    // else on this locked-down job card is read-only.
    if (el.closest('.jc-deliveries')) return true;
    return false;
  };
  const lockOne = el => {
    if (isAllowedField(el)) return;
    if (el.closest('.modal-actions')) return;
    if (el.tagName === 'BUTTON' || el.tagName === 'SELECT') { el.disabled = true; return; }
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      if (el.type === 'checkbox' || el.type === 'radio') lockTickKeepColour(el);
      else el.readOnly = true;
    }
  };
  const lockSubtree = node => {
    if (node.nodeType !== 1) return;
    if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(node.tagName)) lockOne(node);
    node.querySelectorAll && node.querySelectorAll('input, textarea, select, button').forEach(lockOne);
  };
  lockSubtree(root);
  if (_mgrLockObserver) _mgrLockObserver.disconnect();
  _mgrLockObserver = new MutationObserver(mutations => {
    for (const m of mutations) m.addedNodes.forEach(lockSubtree);
  });
  _mgrLockObserver.observe(root, { childList: true, subtree: true });
}

// The job open in the job card (its own coming offcut is left out of its paper pickers).
let _editingJobId = null;
function openEdit(id, opts) {
  opts = opts || {};
  _editingJobId = id;
  _oqPlan = null;
  // Manager station flow (see stationManagerOpenJobCard): same modal, but
  // only Machine + Particulars save, via a PIN-verified endpoint instead
  // of the normal admin/PM saveEdit().
  const managerMode = !!opts.managerStationMode;
  // Opening a job card needs View on Edit, or a delivery / invoicing row (Finance works from this card).
  if (!managerMode && !isSuperAdmin() && !(hasPerm('job_btn_edit', 'view') || canRecordDelivery() || hasPerm('job_btn_pricing', 'view'))) { notify('Not allowed'); return; }
  const j = jobs.find(x=>x.id===id);
  if (!j) return;
  // Lazy-load the machines/operators roster so the particulars-table
  // Name / Signature dropdowns have data. Fire-and-forget — the render
  // below runs immediately; when the fetch resolves we refresh the
  // datalists in place so the dropdowns start showing options.
  ensureOperatorsLoaded();
  // Process-to-CTP (from New) and Process-to-Printing (from CTP) are
  // both offered from inside the Edit modal so the PM can flip status
  // right after tweaking specs, without closing back to the list.
  const processBtn = managerMode ? '' : isInDesign(j)
    ? (canDesign() ? `<button class="btn bf-next" style="font-weight:700;" onclick="openDesignModal(${j.id})" title="Opens the Design window - verify / write the changes, sign, and send it to CTP">Send to CTP</button>` : '')
    : (isNewJob(j) && seeBtn('job_btn_stage_moves'))
    ? `<button id="jc-send-design-btn" class="btn ceo-hide bf-next" style="font-weight:700;" onclick="processJobToCtp(${j.id}, 'design')" title="Design checks the artwork (writes the changes for Artwork changed), signs, and sends it to CTP">Process to Design</button>`
      + `<button id="jc-process-btn" class="btn ceo-hide bf-next" style="font-weight:700;" onclick="processJobToCtp(${j.id}, 'ctp')" title="Into the CTP queue - a New product / Artwork changed job goes without Design">Process to CTP</button>`
    : (isCtpQueue(j) && seeBtn('job_btn_stage_moves'))
      ? `<button class="btn ceo-hide bf-next" style="font-weight:700;" onclick="processJobFromCtp(${j.id})">Process to Printing</button>`
      : ((isPartialDelivery(j) || isMilStockLeft(j) || canCloseUcPending(j)) && seeBtn('job_btn_stage_moves'))
        ? `<button class="btn ceo-hide bf-delivery" style="font-weight:700;" onclick="finalizeAsDelivered(${j.id})" title="Close this job as Delivered without shipping the remaining cartons.">Finalize as Delivered</button>`
        : (canReopenDelivery(j) && seeBtn('job_btn_stage_moves'))
          ? `<button class="btn ceo-hide bf-delivery" style="font-weight:700;" onclick="undoFinalizeDelivery(${j.id})" title="Send this job back to Partially Delivered so the remaining / Ready cartons can be shipped.">Back to Partial Delivery</button>`
          : '';
  const managerBanner = managerMode
    ? `<div style="margin:-4px 0 12px;padding:10px 14px;background:#f5f3ff;color:#5b21b6;border:1px solid #ddd6fe;border-radius:10px;font-weight:600;font-size:13px;text-align:center;">
        Manager view — only Machine and the Particulars table below are editable.
      </div>` : '';
  openModal(`<div class="modal modal-card job-edit-modal" onclick="event.stopPropagation()">
    <h2 style="text-align:center;letter-spacing:1px;">JOB CARD #${j.id}</h2>
    ${(j.stock_group_name || j.group_job_id || j.is_shade_card || productSeqText(j)) ? `<div class="job-card-type-row">
      ${(j.stock_group_name || j.group_job_id) ? '<span class="mil-sign">MIL</span>' : ''}
      ${j.is_shade_card ? '<span class="shade-card-sign">Shade Card</span>' : ''}
      ${productSeqHtml(j)}
    </div>` : ''}
    <div class="ceo-only-block" style="margin:-4px 0 12px;padding:10px 14px;background:#fef3c7;color:#78350f;border:1px solid #fcd34d;border-radius:10px;font-weight:600;font-size:13px;text-align:center;">
      View-only — your role can review this job card but can&rsquo;t edit or save changes.
    </div>
    ${managerBanner}
    ${jobForm(j, { ...opts, editPaperBtns: !managerMode })}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${managerMode ? 'Close' : 'Cancel'}</button>
      ${processBtn}
      ${managerMode ? `<button class="btn btn-primary" onclick="stationManagerSaveJobCard(${j.id})">Save Machine &amp; Particulars</button>` : (canEditJob() ? '<button class="btn btn-primary ceo-hide" onclick="saveEdit(' + j.id + ')">Save Changes</button>' : '')}
    </div>
  </div>`);
  updateStockHint();
  if (typeof updateStockHint2 === 'function') updateStockHint2();
  if (typeof updateStockHint3 === 'function') updateStockHint3();
  renderCutPreview();
  initSpecialsEditor();
  if (j.is_shade_card) prefillNextShadeCardDc();
  // CEO gets the same modal so they can see EVERY spec, but nothing
  // inside it is editable — every input/select/checkbox is locked,
  // and any form-internal button (coating toggles, specials editor,
  // add-package etc.) is disabled. Modal-actions buttons stay live so
  // Cancel still closes the modal.
  if (!managerMode && !canEditJob()) {
    const root = document.querySelector('.job-edit-modal');
    if (root) {
      // The Deliveries box keeps working: recording a delivery / invoicing fields have their own rows.
      const outsideDeliveries = el => !el.closest('.jc-deliveries');
      root.querySelectorAll('input, textarea').forEach(el => {
        if (!outsideDeliveries(el)) return;
        if (el.type === 'checkbox' || el.type === 'radio') lockTickKeepColour(el);
        else el.readOnly = true;
      });
      root.querySelectorAll('select').forEach(el => { if (outsideDeliveries(el)) el.disabled = true; });
      // The Design buttons (Write / Send to CTP, Artwork details) open their own window with their own check, so they
      // stay live for Design (owner, 2026-12-23: the designer's Artwork details button did nothing - it was locked).
      root.querySelectorAll('button').forEach(btn => {
        if (btn.classList.contains('jc-design-live') && canDesign()) return;
        if (!btn.closest('.modal-actions') && outsideDeliveries(btn)) btn.disabled = true;
      });
    }
  }
  // Manager station flow: lock everything except Machine + Particulars.
  if (managerMode) lockJobCardExceptMachineAndParticulars();
}

async function saveEdit(id) {
  const data = getFormData();
  if (!data.name || !data.client) { await alertDialog({ title: 'Name and company are required', kind: 'warn' }); return; }
  const prior = jobs.find(j => j.id === id);
  // Preserve whatever legacy delqty this job already had — never derive
  // it from the Ready to Delivery Qty field (see getFormData()). Only
  // matters for jobs old enough to predate the deliveries[] ledger.
  data.delqty = (prior && prior.delqty) || '';
  const itemChanged   = prior && prior.inventory_item_id !== data.inventory_item_id;
  const sheetsChanged = prior && (prior.sheets || '') !== data.sheets;
  // Paper swap AFTER issuance is a big deal — the job goes back to Pending
  // Stock and the store keeper has to re-issue from the new paper, plus
  // manually enter the return for the old paper when production hands it
  // back. Make sure the editor knows before saving.
  if (itemChanged && prior && prior.issuance_status === 'issued') {
    const ok = await confirmDialog({
      title: `Change paper on Job E-${id}?`,
      message: `Stock was already issued for this job.\n\nChanging the paper will:\n  • Send this job BACK to Pending Stock (re-issuance request with the new paper).\n  • Leave the OLD paper's stock as-is — production still physically has it.\n  • Store keeper will issue the NEW paper from Pending Stock.\n  • When production returns any unused OLD paper, store keeper must enter that return manually.\n\nContinue?`,
      danger: true,
      confirmText: 'Change paper & send back to Pending Stock',
    });
    if (!ok) return;
  }
  if ((itemChanged || sheetsChanged) && !(await checkStockBeforeSave(data))) return;
  showSaving(true);
  try {
    const updated = await api('PUT', `/api/jobs/${id}`, data);
    jobs = jobs.map(j => j.id===id ? {...j,...updated} : j);
    await loadInventory();
    closeModal(); notify('Saved!'); render();
    const plan = (_oqPlan && _oqPlan.jobId === id) ? _oqPlan : null;
    _oqPlan = null;
    if (plan) await oqRunPlan(plan);
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

function openUpdate(id) {
  const j = jobs.find(x=>x.id===id);
  if (!j) return;
  // Block stage advancement while stock issuance is still pending — the
  // job hasn't actually started yet, so updating a stage would be meaningless.
  // Partial issuances CAN advance stages — the shop floor has real
  // paper to work with, only the topping-up is still pending.
  if (j.issuance_status === 'pending') {
    notify('Stock must be issued before updating stages on this job.');
    return;
  }
  const si = j.stage_index || 0;
  const cur = STAGES[si];
  selSection = cur;
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Update Job #${j.id}</h2>
    <div style="font-size:13px;color:#6b6960;margin-bottom:1rem;">${esc(j.name)} &middot; ${esc(j.client)}</div>
    <div class="form-group">
      <label class="form-label">Update stage to <span style="color:var(--text3);font-weight:400">(current: ${cur})</span></label>
      <div class="section-grid">
        ${STAGES.map(s=>`<button class="sec-btn ${selSection===s?'sel':''}" onclick="selectSec('${s}')">${s}</button>`).join('')}
      </div>
    </div>
    <div class="form-group"><label class="form-label">Remark (optional)</label><textarea class="form-ta" id="u-notes" placeholder="Add a remark or reason..."></textarea></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveUpdate(${id})">Save Update</button>
    </div>
  </div>`);
}

function selectSec(s) {
  selSection = s;
  document.querySelectorAll('.sec-btn').forEach(b => b.classList.toggle('sel', b.textContent===s));
}

async function saveUpdate(id) {
  const j = jobs.find(x=>x.id===id);
  if (!j) return;
  const notes = document.getElementById('u-notes').value.trim();
  const target = STAGES.indexOf(selSection);
  if (target < 0) { await alertDialog({ title: 'Please pick a stage.', kind: 'warn' }); return; }
  const by = STAGES[target];
  const time = fmtDMYT(new Date());
  const at = new Date().toISOString(); // unambiguous instant for staleness math
  const prevSi = j.stage_index || 0;
  const stages = { ...(j.stages||{}) };
  const log = [...(j.log||[])];
  for (let i = 0; i < target; i++) {
    if (!stages[i] || stages[i].status !== 'done') {
      stages[i] = { ...(stages[i]||{}), status: 'done', by, time, at };
    }
  }
  const status = target === STAGES.length - 1 ? 'done' : 'active';
  stages[target] = { status, notes, by, time, at };
  for (let i = target + 1; i < STAGES.length; i++) delete stages[i];
  const logNote = notes || (target !== prevSi ? `Moved from ${STAGES[prevSi]}` : 'Stage updated');
  log.push({ stage: STAGES[target], status, notes: logNote, by, time });
  const si = target;
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${id}/stage`, { stage_index: si, stages, log });
    jobs = jobs.map(x => x.id===id ? {...x,...updated} : x);
    closeModal(); notify('Updated!'); render();
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// Clicking the Delivered stage advances the job AND opens the Edit card —
// the operator must still fill in Delivered Cartons Qty, B.No, MFG, EXP,
// MRP, etc., so opening the card automatically prevents those from being
// forgotten before the job is marked Delivered. Both view renderers point
// their last-stage pill at this handler; every other stage uses
// moveToStage() directly.
async function moveToDeliveredAndEdit(id) {
  await moveToStage(id, STAGES.length - 1);
  openEdit(id);
}
// Same "advance then open the card" flow for Ready to Deliver — the QC
// person clicking Ready wants to double-check the numbers and record
// the ready/packets qty before the job actually ships, so open the
// edit modal right after the stage move.
async function moveToReadyAndEdit(id) {
  await moveToStage(id, STAGES.indexOf('Ready to Deliver'));
  openEdit(id);
}

// Pipeline pill click: send a job back to the CTP queue from any state
// past CTP. Server clears issued_items + coatings_done + trailing
// stage entries and flips issuance_status='ctp', stage_index=0.
// Ledger is untouched — store keeper handles any manual return.
async function moveJobToCtp(id) {
  const j = jobs.find(x => x.id === id);
  if (!j) return;
  if (!canStageMoves()) { notify('Only Production Manager / Admin can move jobs back to CTP.'); return; }
  if (j.issuance_status === 'ctp' || j.issuance_status === 'new') return;
  const ok = await confirmDialog({
    title: `Send Job E-${id} back to CTP?`,
    message: `"${j.name}" will leave ${STAGES[j.stage_index || 0]} and reset to the CTP queue.\n\n• Any issued paper stays on the OLD paper's ledger - its issue in the job's History gets "Send to store" for what is left of it.\n• Coatings-done history for this job is cleared — coatings will need to be recorded again.\n• Stage progress past CTP is cleared.\n\nContinue?`,
    danger: true,
    confirmText: 'Send back to CTP',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${id}/move-to-ctp`);
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    notify(`Job E-${id} sent back to CTP`);
    render();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function moveJobToPendingStock(id) {
  const j = jobs.find(x => x.id === id);
  if (!j) return;
  if (!canStageMoves()) { notify('Only Production Manager / Admin can move jobs to Pending Stock.'); return; }
  if (j.issuance_status === 'new' || j.issuance_status === 'ctp') { notify('Job is at CTP — advance it to Printing first.'); return; }
  if (j.issuance_status === 'pending' && (j.stage_index || 0) === 1) return;
  const ok = await confirmDialog({
    title: `Send Job E-${id} to Pending Stock?`,
    message: `"${j.name}" will leave ${STAGES[j.stage_index || 0]} and go back to Pending Stock so the store keeper can re-issue paper.\n\n• Any issued paper stays on the OLD paper's ledger - its issue in the job's History gets "Send to store" for what is left of it.\n• Coatings-done history is cleared — coatings will need to be recorded again.\n• Stage progress past Printing is cleared.\n\nContinue?`,
    danger: true,
    confirmText: 'Send back to Pending Stock',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${id}/move-to-pending-stock`);
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    notify(`Job E-${id} sent back to Pending Stock`);
    render();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function moveToStage(id, target) {
  const j = jobs.find(x=>x.id===id);
  if (!j) return;
  // The pipeline pills themselves render unconditionally for every role —
  // only the server (requireJobsWriter) actually rejects a non-writer's
  // move. Guard here too so a non-writer gets a clear message instead of
  // an unexplained failed request.
  if (!canStageForward()) { notify('Only Production Manager / Admin can move a job between stages.'); return; }
  // Special-case: from Pending Stock, allow moving BACK to CTP (undo an
  // accidental Process to Printing). Runs its own endpoint that flips
  // issuance_status back to 'ctp' AND clears the stale Printing stage
  // entry, so the job pops back into the CTP tab cleanly.
  if (target === 0 && j.issuance_status === 'pending' && (j.stage_index || 0) <= 1) {
    if (!canStageForward()) { notify('Only Production Manager / Admin can move jobs back to CTP.'); return; }
    const ok = await confirmDialog({
      title: `Move Job E-${id} back to CTP?`,
      message: `"${j.name}" will leave Pending Stock and return to the CTP queue for more plate work.`,
      confirmText: 'Move back to CTP',
    });
    if (!ok) return;
    showSaving(true);
    try {
      const updated = await api('POST', `/api/jobs/${id}/move-back-to-ctp`);
      jobs = jobs.map(x => x.id===id ? {...x,...updated} : x);
      notify(`Job E-${id} moved back to CTP`);
      render();
    } catch (e) { notify('Error: ' + e.message); }
    showSaving(false);
    return;
  }
  // Same guard as openUpdate — clicking a pipeline pill shouldn't bypass
  // the issuance step.
  if (j.issuance_status === 'pending') {
    notify('Stock must be issued before moving this job to a stage.');
    return;
  }
  const prevSi = j.stage_index || 0;
  if (target === prevSi) return;
  const time = fmtDMYT(new Date());
  const at = new Date().toISOString(); // unambiguous instant for staleness math
  const by = STAGES[target];
  const stages = { ...(j.stages||{}) };
  const log = [...(j.log||[])];
  for (let i = 0; i < target; i++) {
    if (!stages[i] || stages[i].status !== 'done') {
      stages[i] = { ...(stages[i]||{}), status: 'done', by, time, at };
    }
  }
  const status = target === STAGES.length - 1 ? 'done' : 'active';
  stages[target] = { status, notes: '', by, time, at };
  for (let i = target + 1; i < STAGES.length; i++) delete stages[i];
  log.push({ stage: STAGES[target], status, notes: `Moved from ${STAGES[prevSi]}`, by, time });
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${id}/stage`, { stage_index: target, stages, log });
    jobs = jobs.map(x => x.id===id ? {...x,...updated} : x);
    notify(`Moved to ${STAGES[target]}`); render();
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

async function openHistory(id) {
  const j = jobs.find(x=>x.id===id);
  if (!j) return;
  if (!Array.isArray(j.log)) { try { j.log = await loadJobLog(id); } catch (e) { notify('Could not load the stage log: ' + e.message); } }
  const log = [...(j.log||[])].reverse();
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2>History — #${j.id}</h2>
    <div style="font-size:13px;color:#6b6960;margin-bottom:1rem;">${esc(j.name)} &middot; ${esc(j.client)}</div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:6px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">Stage Log</div>
    ${log.length===0?'<div style="text-align:center;padding:1.5rem;color:#9e9c94">No stage updates yet.</div>':log.map(l=>`
    <div class="history-item">
      <div>
        <span class="h-stage">${esc(l.stage)}</span>
        <span style="margin:0 5px;color:#c0bdb4">&bull;</span>
        <span style="color:${l.status==='done'?'#27500A':l.status==='blocked'?'#791F1F':l.status==='moved'?'#633806':'#0C447C'};font-weight:600">${l.status==='done'?'Completed':l.status==='blocked'?'Blocked':l.status==='moved'?'Stage Changed':'In Progress'}</span>
        ${l.by?`<span style="margin:0 5px;color:#c0bdb4">&bull;</span><span style="color:#6b6960">${esc(withPersonCode(l.by))}</span>`:''}
        ${l.notes?`<div class="h-note">${esc(l.notes)}</div>`:''}
      </div>
      <div class="h-time">${esc(fmtStageTime12(l.time))}</div>
    </div>`).join('')}
    <div style="font-size:12px;color:var(--text2);margin:14px 0 6px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">Floor Notes</div>
    <div id="job-floor-notes" style="font-size:13px;color:var(--text2);">Loading…</div>
    <div style="font-size:12px;color:var(--text2);margin:14px 0 6px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">Audit Log</div>
    <div id="job-audit-content" style="font-size:13px;color:var(--text2);">Loading…</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
  // Floor notes (station → station messages, incl. voice) load in parallel
  // with the audit log — each section fills in as its request lands.
  api('GET', `/api/jobs/${id}/station-notes`).then(notes => {
    const el = document.getElementById('job-floor-notes');
    if (!el) return;
    el.innerHTML = notes.length ? notes.map(n => `
      <div class="hist-floor-note">
        <div class="sn-from">${n.kind === 'voice' ? 'Voice' : 'Message'} &middot; ${esc(STAGES[n.stage_index] || 'Stage ' + n.stage_index)} → ${esc(STAGES[n.stage_index + 1] || 'next')} · ${esc(withPersonCode(n.operator_name || ''))} · ${fmtDMYT12(n.created_at)}${n.heard_at ? ' · ✓ heard' : ''}</div>
      ${n.body ? `<div class="sn-body">${esc(n.body)}</div>` : ''}
        ${n.kind === 'voice' ? (n.audio ? `<audio controls preload="metadata" src="${n.audio}"></audio>` : '<div style="font-style:italic;font-size:12px;">(voice note expired — audio kept 30 days)</div>') : ''}
      </div>`).join('') : '<div class="empty">No notes between stations on this job.</div>';
  }).catch(e => {
    const el = document.getElementById('job-floor-notes');
    if (el) el.innerHTML = 'Error: ' + e.message;
  });
  try {
    const [audit, revs] = await Promise.all([
      api('GET', `/api/audit?entity_type=job&entity_id=${id}`),
      api('GET', `/api/jobs/${id}/paper-reversals`).catch(() => []),
    ]);
    document.getElementById('job-audit-content').innerHTML = renderAuditFeed(jhWithReversals(audit, revs), { jobId: id });
  } catch(e) {
    document.getElementById('job-audit-content').innerHTML = 'Error: ' + e.message;
  }
}

// Hard-deletes a job. Admin only — server also enforces. The inventory
// ledger keeps its rows (FK is ON DELETE SET NULL on inventory_transactions.job_id),
// so historical consumption stays traceable even after the job is gone.
async function deleteJob(id) {
  if (!hasPerm('job_btn_delete')) return;
  const j = jobs.find(x => x.id === id);
  if (!j) return;
  const ok = await confirmDialog({
    title: `Move Job E-${id} to Archive?`,
    message: `"${j.name}"\n\nIt'll stay in the Archive, where you can restore it. Inventory ledger entries are preserved.`,
    danger: true,
    confirmText: 'Move to Archive',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/jobs/${id}`);
    jobs = jobs.filter(x => x.id !== id);
    await loadInventory();
    notify('Job moved to Archive'); render();
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// Issue stock for a pending job — admin, stock, and user roles can all do
// it (server enforces too via requireWriteUser). CEO is read-only and gets
// blocked by canIssueStock(). Confirms before deducting real inventory.
// Flip a new-job into the production queue. Confirms first so the PM
// doesn't do it by accident (once processed, the store keeper sees it
// and can start issuing paper). Refreshes locally so the tab counts
// update in place.
// Force-close a partially-delivered job as Delivered without waiting
// for the remaining cartons — used when the shop decides not to ship
// the balance (customer accepted a short lot, order cancelled, etc.).
// Same green "Process" button style everywhere; confirmation includes
// the remaining qty so the PM knows exactly what they're waiving.
async function finalizeAsDelivered(id) {
  if (!canStageMoves()) { notify('Only Production Manager / Admin can finalize deliveries.'); return; }
  const j = jobs.find(x => x.id === id);
  if (!j) return;
  if (!isPartialDelivery(j) && !isMilStockLeft(j) && !canCloseUcPending(j)) { notify('This job is not a partial delivery.'); return; }
  const booked = parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) || 0;
  const shipped = totalDeliveredCartons(j) || (parseFloat(String(j.delqty || '').replace(/[^0-9.\-]/g, '')) || 0);
  const remaining = booked ? Math.max(0, booked - shipped) : 0;
  const noShade = isShadePending(j);
  const ok = await confirmDialog({
    title: `Finalize Job E-${id} as Delivered?`,
    message: `"${j.name}" has ${shipped.toLocaleString()} of ${booked.toLocaleString()} cartons shipped.\n\nThis closes the job as Delivered and waives the remaining ${remaining.toLocaleString()} cartons — no more shipments can be recorded.${noShade ? ' Its shade card delivery is not asked for any more.' : ''}`,
    confirmText: 'Finalize as Delivered',
  });
  if (!ok) return;
  // Own stage-move (rather than delegating to moveToStage) so the final
  // stage entry can be stamped `finalized: true` — a deliberate waiver,
  // not just a job that happens to be sitting at Delivered with a real
  // shortfall. isPartialDelivery() checks this flag to stop treating a
  // knowingly-closed job as still partial/READY once it's been waived
  // here, while an un-finalized job with a genuine ledger gap still
  // correctly shows as partial.
  const target = STAGES.length - 1;
  const time = fmtDMYT(new Date());
  const at = new Date().toISOString();
  const by = STAGES[target];
  const stages = { ...(j.stages || {}) };
  const log = [...(j.log || [])];
  for (let i = 0; i < target; i++) {
    if (!stages[i] || stages[i].status !== 'done') stages[i] = { ...(stages[i] || {}), status: 'done', by, time, at };
  }
  stages[target] = { status: 'done', notes: `Finalized — ${remaining.toLocaleString()} cartons waived`, by, time, at, finalized: true };
  log.push({ stage: STAGES[target], status: 'done', notes: `Finalized as Delivered by ${by} — ${remaining.toLocaleString()} cartons waived`, by, time });
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${id}/stage`, { stage_index: target, stages, log });
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
  } catch (e) { notify('Error: ' + e.message); showSaving(false); return; }
  showSaving(false);
  closeModal();
  render();
  notify(`Job E-${id} finalized as Delivered`);
}

// Undo of finalizeAsDelivered() (owner, 2026-10-10): a job finalized by
// mistake goes back to Partially Delivered - stage back to Ready to
// Deliver, the Delivered stage entry (with its finalized stamp) removed,
// so the remaining cartons can be shipped again. The Ready to Deliver
// entry goes back to open only when Finalize itself closed it.
// Also (owner, 2026-10-10): a job Fully Delivered against its booked qty
// that still has Ready cartons not shipped (e.g. booked 91,000, shipped
// 100,500, Ready 108,000) can go back the same way. It is stamped
// stages[6].reopened so it stays Partially Delivered past its booked qty,
// and closes again once the Ready cartons are shipped (server
// computeDeliveryUpdate) or with Finalize as Delivered.
function isFinalizedDelivery(j) { return !!(j && (j.stage_index || 0) === 7 && j.stages && j.stages[7] && j.stages[7].finalized); }
function isReopenedDelivery(j) { return !!(j && (j.stage_index || 0) === 6 && j.stages && j.stages[6] && j.stages[6].reopened); }
function deliveredReadyLeft(j) { return (j && !isShadeOnly(j)) ? Math.max(0, readyCartonsTotal(j) - totalDeliveredCartons(j)) : 0; }
// Also a job closed within its company's tolerance, short of the PO - to print and ship the rest.
function deliveredShortOfPo(j) {
  const booked = parseFloat(String((j && j.qty) || '').replace(/[^0-9.\-]/g, '')) || 0;
  const shipped = totalDeliveredCartons(j);
  return booked > 0 && shipped > 0 && shipped < booked;
}
function canReopenDelivery(j) { return !!(j && (j.stage_index || 0) === 7 && (isFinalizedDelivery(j) || deliveredReadyLeft(j) > 0 || deliveredShortOfPo(j))); }
async function undoFinalizeDelivery(id) {
  if (!canStageMoves()) { notify('Only Production Manager / Admin can send a delivered job back to Partial Delivery.'); return; }
  const j = jobs.find(x => x.id === id);
  if (!j || !canReopenDelivery(j)) { notify('This job has nothing left to deliver.'); return; }
  const finalized = isFinalizedDelivery(j);
  const booked = parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) || 0;
  const shipped = totalDeliveredCartons(j) || (parseFloat(String(j.delqty || '').replace(/[^0-9.\-]/g, '')) || 0);
  const readyLeft = deliveredReadyLeft(j);
  // Closed within the company's tolerance, short of the PO, nothing Ready left.
  const tolClosed = !finalized && readyLeft <= 0 && booked > shipped;
  const remaining = finalized ? (booked ? Math.max(0, booked - shipped) : 0) : (tolClosed ? booked - shipped : readyLeft);
  const ok = await confirmDialog({
    title: `Send Job E-${id} back to Partial Delivery?`,
    message: tolClosed
      ? `"${j.name}" was delivered within the company's tolerance: ${shipped.toLocaleString()} of ${booked.toLocaleString()} cartons.\n\nThis sends it back to Partially Delivered so the remaining ${remaining.toLocaleString()} can be printed and shipped. It closes again at the full PO, or with Finalize as Delivered.`
      : finalized
      ? `"${j.name}" was finalized with ${shipped.toLocaleString()} of ${booked.toLocaleString()} cartons shipped.\n\nThis undoes the Finalize: the job goes back to Partially Delivered and the remaining ${remaining.toLocaleString()} cartons can be shipped again.`
      : `"${j.name}" is Fully Delivered (${shipped.toLocaleString()} shipped against ${booked.toLocaleString()} booked), but ${readyLeft.toLocaleString()} Ready cartons have not been shipped.\n\nThis sends it back to Partially Delivered so you can record a delivery for them. It closes again once they are shipped, or with Finalize as Delivered.`,
    confirmText: 'Back to Partial Delivery',
  });
  if (!ok) return;
  const ready = STAGES.indexOf('Ready to Deliver');
  const stages = { ...(j.stages || {}) };
  const fin = stages[7] || {};
  if (finalized) {
    if (stages[ready] && stages[ready].by === STAGES[7] && stages[ready].at === fin.at) stages[ready] = { ...stages[ready], status: 'active' };
  } else {
    stages[ready] = { ...(stages[ready] || {}), status: 'active', reopened: true };
  }
  delete stages[7];
  const who = (currentUser && (currentUser.name || currentUser.email)) || 'Admin';
  const log = [...(j.log || []), { stage: STAGES[ready], status: 'active', notes: finalized ? `Finalize undone by ${who} - back to Partial Delivery (${remaining.toLocaleString()} cartons still to ship)` : tolClosed ? `Sent back to Partial Delivery by ${who} - delivered within tolerance, ${remaining.toLocaleString()} cartons to the full PO` : `Sent back to Partial Delivery by ${who} - ${remaining.toLocaleString()} Ready cartons not shipped yet`, by: who, time: fmtDMYT(new Date()) }];
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${id}/stage`, { stage_index: ready, stages, log });
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
  } catch (e) { notify('Error: ' + e.message); showSaving(false); return; }
  showSaving(false);
  closeModal();
  render();
  notify(`Job E-${id} is back in Partially Delivered`);
}

async function processJobToCtp(id, sendToDesign) {
  if (!canStageMoves()) { notify('Only Production Manager / Admin can process jobs to CTP.'); return; }
  const j = jobs.find(x => x.id === id);
  if (!j || !isNewJob(j) || isInDesign(j)) return;
  // The job card open on the screen may have a type not saved yet (owner, 2026-12-03).
  const openHere = jobTypeTicksOnCard() && String((document.getElementById('f-editing-id') || {}).value || '') === String(id);
  const type = openHere ? jobTypeFromForm() : (j.job_type || '');
  // A Repeat / Shade Card sent to Design by the PM to verify (owner, 2026-12-15). sendToDesign 'ctp': the Process to CTP
  // button beside Process to Design (owner, 2026-12-22) - straight to CTP, a New product / Artwork changed job too.
  const skip = sendToDesign === 'ctp' && jobTypeGoesToDesign(type);
  const forced = (sendToDesign === true || sendToDesign === 'design') && !jobTypeGoesToDesign(type);
  const toDesign = !skip && (forced || jobTypeGoesToDesign(type));
  const ok = await confirmDialog({
    title: toDesign ? `Send Job E-${id} to Design?` : `Process Job E-${id} to CTP?`,
    message: skip
      ? `"${j.name}" is ${type === 'new_product' ? 'a New product' : 'Artwork changed'} - it goes straight to the CTP queue, WITHOUT Design checking it. The CTP operator can then pick it up.`
      : forced
      ? `"${j.name}" goes to Design to verify: the designers check the artwork, tick it verified, sign, and send it to CTP. The Store's Pending Stock gets it then too.`
      : toDesign
      ? (type === 'new_product'
        ? `"${j.name}" - new product. It goes to Design first: the designers check the artwork, tick it verified, and send it to CTP. The Store's Pending Stock gets it then too.`
        : `"${j.name}" - artwork changed. It goes to Design first: the designers write the changes on the job card, sign, and send it to CTP. The Store's Pending Stock gets it then too.`)
      : `"${j.name}" will move into the CTP queue. The CTP operator can then pick it up and start making plates.`,
    confirmText: toDesign ? 'Send to Design' : 'Process to CTP',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const body = { ...(openHere ? { job_type: type } : {}), ...(forced ? { to_design: true } : {}), ...(skip ? { skip_design: true } : {}) };
    const updated = await api('POST', `/api/jobs/${id}/process-to-ctp`, Object.keys(body).length ? body : undefined);
    const idx = jobs.findIndex(x => x.id === id);
    if (idx >= 0) jobs[idx] = updated;
    // If the button was clicked from inside the Edit modal, close it so
    // the user lands back on the jobs list where the job now sits in
    // the CTP tab. No-op when the modal wasn't open.
    closeModal();
    render();
    notify(isInDesign(updated) ? `Job E-${id} sent to Design` : `Job E-${id} moved to CTP queue`);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// The job type on the open job card - '' if none picked.
// The ticks (owner, 2026-12-03): Artwork changed wins (design_change - goes to Design), else New product / Repeat.
// A Shade Card can also be a New product or Artwork changed (owner, 2026-12-05) - its own tick stays beside them.
function jobTypeFromForm() {
  const on = id => !!(document.getElementById(id) || {}).checked;
  if (on('f-jt-artwork')) return 'design_change';
  if (on('f-jt-new')) return 'new_product';
  if (on('f-jt-repeat')) return 'repeat';
  return '';
}
// Design before CTP (owner, 2026-12-05): an Artwork changed job (Design writes the changes) and a New product (Design
// verifies it).
function jobTypeGoesToDesign(type) { return type === 'design_change' || type === 'new_product'; }
function jobTypeTicksOnCard() { return !!document.getElementById('f-jt-new'); }
// New product and Repeat are one or the other; Artwork changed is an old job whose artwork changed, so it ticks Repeat
// (not on a Shade Card - a Shade Card + Artwork changed is fine on its own). Shade Card goes with any of them.
function jobTypeTicked(id) {
  const g = x => document.getElementById(x);
  const nw = g('f-jt-new'), rp = g('f-jt-repeat'), aw = g('f-jt-artwork'), sc = g('f-is-shade-card');
  const shade = !!(sc && sc.checked);
  const el = g(id);
  const awWas = id === 'f-jt-artwork' ? !(el && el.checked) : !!(aw && aw.checked);
  if (el && el.checked) {
    if (id === 'f-jt-new' && rp) { rp.checked = false; if (aw) aw.checked = false; }
    if (id === 'f-jt-repeat' && nw) nw.checked = false;
    if (id === 'f-jt-artwork') { if (rp && !shade) rp.checked = true; if (nw) nw.checked = false; }
  } else if (id === 'f-jt-repeat' && aw && !shade) aw.checked = false;
  if (aw && awWas !== aw.checked) jobChecksFollowType();   // Artwork changed on / off: Approval and Shade Card follow
  jobTypeApply();
}
// What the ticks open: the Design box (Artwork changes, or the new product's verification), and the job card's button
// (Process to Design / CTP).
function jobTypeApply() {
  const type = jobTypeFromForm();
  const toDesign = jobTypeGoesToDesign(type);
  const box = document.getElementById('f-design-box');
  if (box) {
    box.style.display = '';   // on every job card (owner, 2026-12-15)
    const tl = document.getElementById('f-design-title'), bd = document.getElementById('f-design-body');
    if (box.dataset.always !== '1') {   // not with Design yet - nothing written in it
      if (tl) tl.innerHTML = type === 'design_change' ? 'Design check - artwork changes' : 'Design check';
      if (bd) bd.innerHTML = type === 'new_product'
        ? '<span style="color:#0284c7;font-weight:700;">&#9744; Not verified yet</span> <span style="color:var(--text3);font-style:italic;">- Process to Design: Design checks the artwork and ticks it verified before CTP.</span>'
        : type === 'design_change'
        ? '<span style="color:var(--text3);font-style:italic;">Process to Design - the designers write the artwork changes here.</span>'
        : '<span style="color:var(--text3);font-style:italic;">Not sent to Design.</span>';
    }
  }
  // Process to Design and Process to CTP both stay on the card, whatever the type (owner, 2026-12-22).
}
// Set the ticks to a type (the card's own filling - a product with jobs makes it Repeat).
function jobTypeSetTicks(type) {
  const g = x => document.getElementById(x);
  if (!g('f-jt-new')) return;
  const shade = !!(g('f-is-shade-card') || {}).checked;
  g('f-jt-new').checked = type === 'new_product';
  g('f-jt-repeat').checked = type === 'repeat' || (type === 'design_change' && !shade);
  g('f-jt-artwork').checked = type === 'design_change';
  jobTypeApply();
}
function shadeCardTickChanged() { jobTypeTicked('f-is-shade-card'); }
// Design (owner, 2026-12-03): the designers write the changes, sign (their login), and send the job to CTP.
function openDesignModal(id) {
  const j = jobs.find(x => x.id === id);
  if (!j || !isInDesign(j)) return;
  if (j && oldProductWait(j.name, () => openDesignModal(id), 'Check the connection and open it again.')) return;   // the product's details come from all its jobs
  const d = j.design || {};
  const can = canDesign();
  // A New product (owner, 2026-12-05): Design checks the artwork and ticks it verified; notes are optional. A Repeat /
  // Shade Card the PM sent to Design is verified the same way (owner, 2026-12-15).
  const verify = j.job_type !== 'design_change';
  const sentLine = d.sent_by ? ` Sent to Design by ${esc(d.sent_by)}${d.sent_at ? ' on ' + esc(fmtDMYT12(new Date(d.sent_at))) : ''}.` : '';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:620px;">
    <h2 style="margin:0 0 4px;">Design &middot; E-${j.id}${verify ? ` <span style="font-size:13px;font-weight:700;color:#7c3aed;">&middot; ${j.job_type === 'new_product' ? 'New product' : 'to verify'}</span>` : ''}</h2>
    <div style="font-size:13px;font-weight:700;">${esc(j.name || '')}${j.client ? ` <span style="font-weight:500;color:var(--text2);">&middot; ${esc(j.client)}</span>` : ''}</div>
    ${verify
      ? `<div style="font-size:12px;color:var(--text2);margin:4px 0 10px;">${j.job_type === 'new_product' ? 'A new product' : 'Sent by the PM to verify'}. Check its artwork and tick that it is verified - it prints on the job card with your name. <b>Send to CTP</b> moves the job to CTP and the Store's Pending Stock.${sentLine}</div>
    <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;margin-bottom:12px;border:1.5px solid ${d.verified ? '#16a34a' : '#7dd3fc'};border-radius:8px;background:${d.verified ? '#f0fdf4' : '#e0f2fe'};font-weight:700;cursor:pointer;">
      <input type="checkbox" id="dz-verified" ${d.verified ? 'checked' : ''} ${can ? '' : 'disabled'} style="width:20px;height:20px;"> I have checked the artwork - verified</label>
    <div class="form-group"><label class="form-label">Notes <span style="font-weight:400;color:var(--text2);">(optional)</span></label>
      <textarea id="dz-changes" rows="3" maxlength="4000" style="width:100%;box-sizing:border-box;" ${can ? '' : 'disabled'} placeholder="anything CTP should know ...">${esc(d.changes || '')}</textarea></div>`
      : `<div style="font-size:12px;color:var(--text2);margin:4px 0 10px;">Artwork changed. Write what was changed - it prints on the job card in <b>Artwork changes</b>, before the CTP details, with your name. <b>Send to CTP</b> moves the job to CTP and the Store's Pending Stock.${sentLine}</div>
    <div class="form-group"><label class="form-label">Artwork changes *</label>
      <textarea id="dz-changes" rows="6" maxlength="4000" style="width:100%;box-sizing:border-box;" ${can ? '' : 'disabled'} placeholder="e.g. new barcode, MRP changed to Rs 450, logo moved, new colour Pantone 286 ...">${esc(d.changes || '')}</textarea></div>
    <div class="form-group" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;"><label class="form-label" style="margin:0;">Product revision</label>
      <input type="number" id="dz-rev" min="1" max="999" step="1" value="${productRevisionOf(productOfName(j.name).key)}" ${can && (isSuperAdmin() || hasPerm('products_btn_new', 'yes')) ? '' : 'disabled'} style="width:80px;">
      <span style="font-size:11.5px;color:var(--text2);">How many times the artwork was revised - type it; it prints on the Artwork Specification Form, the old one goes into its history.</span></div>`}
    <div class="form-group"><label class="form-label">Remarks <span style="font-weight:400;color:var(--text2);">(the reason - prints on the job card)</span></label>
      <textarea id="dz-remarks" rows="2" maxlength="1000" style="width:100%;box-sizing:border-box;" ${can ? '' : 'disabled'} placeholder="e.g. why it was changed / held ...">${esc(d.remarks || '')}</textarea></div>
    ${designArtworkHtml(j, can)}
    <div class="form-group" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;"><label class="form-label" style="margin:0;">Designer - sign *</label>
      <select id="dz-designer" ${can ? '' : 'disabled'} style="min-width:200px;"><option value="">Loading designers ...</option></select>
      <span style="font-size:11.5px;color:var(--text2);">Who is signing - the name prints in Designer - sign.</span></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${can ? 'Cancel' : 'Close'}</button>
      <button class="btn" onclick="printProductSheetForJob(${j.id})" title="The product's details - staple it with the job card">Artwork Specification Form</button>
      ${verify ? '' : `<button class="btn" onclick="printProductSheetForJob(${j.id}, 'destruction')" title="The old revision's artwork, plates and shade card destroyed - signed by Design, CTP and the Production Manager">Destruction form</button>`}
      ${can ? `<button class="btn" onclick="saveDesign(${j.id}, false)">Save</button>
      <button class="btn bf-next" onclick="saveDesign(${j.id}, true)">Send to CTP</button>` : ''}
    </div>
  </div>`);
  setTimeout(() => { const el = document.getElementById('dz-changes'); if (el && can) el.focus(); }, 50);
  designFillDesigners(d);
  designArtworkFill(j);
}
