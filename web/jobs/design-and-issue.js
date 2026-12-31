// ── Artwork details in the Design window (owner, 2026-12-22: "the designer should fill all the artwork details") ──
// The Artwork Specification Form's details: Item Code, UPS, No. of Colors / Plates, Inside Leaflet, Plate size, the
// plates by name, Die, Special Colors. Saved on the product (Products tab - the next job card of it fills itself) and
// on this job card, which prints them.
function designArtworkCtx(j) {
  const key = productOfName(j.name).key;
  const g = key ? productGroupFresh(key) : null;
  const v = g ? productDetailValues(g) : { code: j.jobcode || '', ups: j.ups || '' };
  const c = key ? productColorsOf(key, g && g.jobs) : { colors: '', leaflet: false };
  return { key, g, v, c, slots: key ? productPlateSlots(key, g && g.jobs) : [], size: key ? productPlateSizeOf(key) : '' };
}
// The designer changes the artwork details on the job card (owner, 2026-12-22: "designer will also verify this and can
// change it"); they go onto the product (Products tab) only for someone with Products - New / Edit.
function designArtCan(can) { return !!can; }
function designProductCan(can) { return !!can && (isSuperAdmin() || hasPerm('products_btn_new', 'yes')); }
function designDieCan(can) { return !!can && (isSuperAdmin() || hasPerm('die_btn_edit', 'yes')); }
// The job card's checks the designer verifies (owner, 2026-12-22: "artwork matter color plates leaflet or not these are
// also designer checks too also the coatings"): Artworks & Matter Approval, Shade Card, Plates, and the coatings.
// No. of Colors and Inside Leaflet are with the artwork details above them.
// platesAbove: the Plates box is beside Colors in the artwork details (owner, 2026-12-25), not here.
function designChecksHtml(j, can, platesAbove) {
  const p = (j && j.particulars) || {};
  const yes = k => String(((p[k] || {}).quantity) || '').trim().toLowerCase() === 'yes';
  const dis = can ? '' : 'disabled';
  const coats = new Set(Array.isArray(j && j.coatings) ? j.coatings : []);
  const tick = (id, on, label) => `<label style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px;cursor:pointer;"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} ${dis} style="width:18px;height:18px;"> ${label}</label>`;
  return `<div style="border-top:1px dashed #c4b5fd;margin-top:10px;padding-top:8px;">
    <div class="dash-flbl" style="margin-bottom:4px;">Job card checks</div>
    <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
      ${tick('dz-amma', yes('artworks_matter_approval'), 'Artworks &amp; Matter Approval')}
      ${tick('dz-shade', yes('shade_card'), 'Shade Card')}
      ${tick('dz-noshade', yes('no_shade_card'), 'No Shade Card')}
      ${tick('dz-eleaflet', yes('e_leaflet'), 'E-Leaflet')}
      ${platesAbove ? '' : `<label style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px;">Plates <input type="text" id="dz-plates-qty" value="${esc(((p.plates || {}).quantity) || '')}" placeholder="count" ${dis} style="width:70px;padding:5px 7px;border:1px solid var(--border);border-radius:6px;"></label>`}
    </div>
    <div class="dash-flbl" style="margin-bottom:4px;">Coatings</div>
    <div id="dz-coats" style="display:flex;gap:6px 14px;flex-wrap:wrap;">${COATING_OPTS.map(c => `<label style="display:flex;align-items:center;gap:5px;font-size:13px;cursor:pointer;"><input type="checkbox" value="${esc(c)}" ${coats.has(c) ? 'checked' : ''} ${dis} style="width:16px;height:16px;"> ${esc(c)}</label>`).join('')}</div>
  </div>`;
}
function designArtworkHtml(j, can) {
  const x = designArtworkCtx(j);
  const canArt = designArtCan(can), canProd = designProductCan(can), canDie = designDieCan(can);
  if (!x.key) return `<div id="dz-art" data-can="${canArt ? 1 : 0}" data-prod="0" data-die="0" data-key="" style="border:1.5px solid #c4b5fd;border-radius:10px;padding:10px 12px;margin-bottom:12px;background:#faf5ff;">
    <div style="font-weight:800;color:#6d28d9;">Artwork details</div>${designChecksHtml(j, canArt)}</div>`;
  const dis = canArt ? '' : 'disabled';
  const specials = productSpecialsFor(x.key);
  const canSpecials = !!can && (isSuperAdmin() || hasPerm('products_btn_specials', 'yes'));
  const box = 'width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:13px;';
  const f = (id, label, val, ph, w) => `<div style="flex:1 1 ${w || 140}px;min-width:0;"><div class="dash-flbl">${label}</div><input type="text" id="${id}" value="${esc(val || '')}" placeholder="${ph}" ${dis} style="${box}"></div>`;
  return `<div id="dz-art" data-can="${canArt ? 1 : 0}" data-prod="${canProd ? 1 : 0}" data-die="${canDie ? 1 : 0}" data-key="${esc(x.key)}" style="border:1.5px solid #c4b5fd;border-radius:10px;padding:10px 12px;margin-bottom:12px;background:#faf5ff;">
    <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;"><span style="font-weight:800;color:#6d28d9;">Artwork details</span><span style="font-size:12.5px;">Revision <b>${productRevisionOf(x.key)}</b>${x.g && x.g.master && x.g.master.design ? ` &middot; <b style="white-space:pre-wrap;">${esc(x.g.master.design)}</b>` : ''}</span></div>
    <div style="font-size:11.5px;color:var(--text2);margin:2px 0 8px;">Fill these from the artwork. They go on this job card${canProd ? ' and on the product in the Products tab, so its next job card fills itself' : ' (the product in the Products tab changes only for someone with Products - New / Edit)'}.</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:8px;">
      ${f('dz-code', 'Item Code', j.jobcode || x.v.code, 'e.g. 4000004120')}
      ${f('dz-ups', 'UPS', j.ups || x.v.ups, 'e.g. 6', 80)}
      <div style="flex:1 1 90px;min-width:0;"><div class="dash-flbl">Colors</div><input type="text" id="pp-count" value="${esc(x.c.colors)}" placeholder="e.g. 4 or 4+1" ${dis} oninput="platesFollowColors(document.getElementById('pp-count'), document.getElementById('dz-plates-qty'), document.getElementById('pp-leaflet')); ppRedraw()" style="${box}"></div>
      <div style="flex:1 1 90px;min-width:0;"><div class="dash-flbl">Plates</div><input type="text" id="dz-plates-qty" value="${esc(String(((((j.particulars || {}).plates) || {}).quantity) || '').trim() || (x.c.colors ? String(plateTotalOf(x.c.colors, x.c.leaflet) || x.c.colors) : ''))}" placeholder="as the colors" ${dis} title="Fills itself from Colors and Inside Leaflet (the leaflet's plate counted) - change it if the plates are not that" style="${box}"></div>
      <label style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px;padding-bottom:6px;cursor:pointer;"><input type="checkbox" id="pp-leaflet" ${x.c.leaflet ? 'checked' : ''} ${dis} onchange="platesFollowColors(document.getElementById('pp-count'), document.getElementById('dz-plates-qty'), document.getElementById('pp-leaflet')); ppRedraw()" style="width:18px;height:18px;"> Inside Leaflet</label>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
      <div style="flex:1 1 220px;min-width:0;"><div class="dash-flbl">Die</div>
        <select id="dz-die" ${canDie ? '' : 'disabled'} onchange="document.getElementById('dz-die-new').style.display = this.value === 'new' ? '' : 'none'" style="${box}"><option value="">Loading dies ...</option></select>
        <input type="text" id="dz-die-new" placeholder="the new die's size, e.g. 120x45x30" style="${box}display:none;margin-top:6px;"></div>
    </div>
    <div style="${PLATE_SET_BOX}margin-top:0;background:#fff;">
      <div id="dz-set-head"><b style="font-size:12px;">Plates</b></div>
      <div class="pset-row"><input type="text" id="pp-size" class="pset-size" list="pp-size-dl" autocomplete="off" value="${esc(x.size)}" placeholder="plate size" title="Plate size" ${dis}><datalist id="pp-size-dl"></datalist>
        <div id="pp-slots" class="pset-plates">${ppSlotsHtml(x.slots, canArt, x.c)}</div></div>
    </div>
    <div id="dz-older-sets" data-key="${esc(x.key)}" data-can="${canArt ? 1 : 0}"></div>
    <div style="margin-top:8px;font-size:12.5px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><span class="dash-flbl" style="margin:0;">Special Colors</span> <b>${specials.length ? esc(specialColorsText(specials)) : '&mdash;'}</b>
      ${canSpecials ? `<button type="button" class="btn btn-sm" onclick="designOpenSpecials(${j.id})" title="Save first - this window closes and the product's Special Colors open">Edit Special Colors</button>` : ''}</div>
    ${designChecksHtml(j, canArt, true)}
  </div>`;
}
// The product's older plate sets in the artwork window, edited on their own as in the Products tab.
function artworkOlderSetsFill() {
  const el = document.getElementById('dz-older-sets'); if (!el) return;
  const key = el.dataset.key, canEdit = el.dataset.can === '1' && plateCanEditSet();
  artworkSetLoad(key).then(sets => {
    if (!el.isConnected) return;
    const older = (sets && sets.older) || [];
    el.innerHTML = older.length ? older.map(s => plateOlderSetHtml(key, s, canEdit && !!s.no, '')).join('').replace(/list="pt-size-dl"/g, 'list="pp-size-dl"') : '';
  });
}
// The dies list and the plate sizes - fetched once the window is open.
async function designArtworkFill(j) {
  const art = document.getElementById('dz-art'); if (!art) return;
  const key = art.dataset.key;
  if (art.dataset.can === '1') api('GET', '/api/plates/sizes').then(list => { const dl = document.getElementById('pp-size-dl'); if (dl && Array.isArray(list)) dl.innerHTML = [...new Set(list.map(s => s.name).filter(Boolean))].map(n => `<option value="${esc(n)}">`).join(''); }).catch(() => {});
  // What the product has no plate size / colour for comes from its newest plate set - only into boxes still empty.
  if (key) {
    _artworkSets.delete(key);
    artworkSetLoad(key).then(sets => {
      if (!art.isConnected) return;
      artworkOlderSetsFill();
      const set = sets && sets.newest; if (!set) return;
      const head = art.querySelector('#dz-set-head'); if (head) head.innerHTML = plateSetHeadHtml(set);
      const size = art.querySelector('#pp-size'); if (size && !size.value.trim() && set.size_name) size.value = set.size_name;
      art.querySelectorAll('.pp-card').forEach(card => {
        const l = card.querySelector('.pp-slot'), n = card.querySelector('.pp-name');
        if (l && n && !n.value.trim()) n.value = artworkSetColour(set, l.tagName === 'SELECT' ? l.value : l.dataset.slot);
      });
    });
  }
  await loadDies();
  const sel = document.getElementById('dz-die'); if (!sel) return;
  const cur = productDiesOf(key).filter(d => d.link.status === 'current');
  const all = (diesData && Array.isArray(diesData.dies)) ? diesData.dies : [];
  sel.innerHTML = '<option value="">- no die / not known yet -</option>'
    + all.map(d => `<option value="${d.id}" ${cur.length && cur[0].id === d.id ? 'selected' : ''}>${esc(dieLabel(d))}</option>`).join('')
    + (art.dataset.die === '1' ? '<option value="new">+ A new die (type its size)</option>' : '');
  sel.dataset.was = cur.length ? String(cur[0].id) : '';
}
function designOpenSpecials(id) {
  const j = jobs.find(x => x.id === id); if (!j) return;
  const g = productGroupFresh(productOfName(j.name).key); if (!g) return;
  __productGroupsCache.push(g);
  openProductSpecialsModal(__productGroupsCache.length - 1);
}
// Saves the product's details (the Products tab) and returns what goes on the job card. null = nothing to save here.
async function designArtworkSave(job0) {
  const art = document.getElementById('dz-art');
  if (!art || (art.dataset.can !== '1' && art.dataset.die !== '1')) return null;
  const key = art.dataset.key;
  const g = id => String((document.getElementById(id) || {}).value || '').trim();
  const out = {};
  // The job card's checks and coatings.
  if (art.dataset.can === '1') {
    out.amma = !!(document.getElementById('dz-amma') || {}).checked;
    out.shade = !!(document.getElementById('dz-shade') || {}).checked;
    out.noshade = !!(document.getElementById('dz-noshade') || {}).checked;
    out.eleaflet = !!(document.getElementById('dz-eleaflet') || {}).checked;
    out.plates_qty = g('dz-plates-qty') || g('pp-count');   // left empty: as many as the colours
    out.coatings = [...document.querySelectorAll('#dz-coats input[type=checkbox]:checked')].map(c => c.value);
  }
  if (!key) return out;
  // An older set changed here but not saved on its own bar goes with this Save.
  for (const box of art.querySelectorAll('.pset')) {
    const bar = box.querySelector('[data-ps-save]');
    if (!bar || bar.style.display !== 'flex') continue;
    await api('PUT', `/api/plates/product/${encodeURIComponent(key)}/sets/${+box.dataset.no}`, psetBody(box));
    bar.style.display = 'none';
    platesAll = null; stationPlInvRows = null; _jobPlateSet.clear(); _artworkSets.clear();
  }
  const x = designArtworkCtx(job0);
  const name = (x.g && x.g.name) || productOfName(job0.name).name || job0.name;
  if (art.dataset.can === '1') {
    const colors = {}, slots = [];
    for (const card of document.querySelectorAll('#dz-art .pp-card')) {
      const s = card.querySelector('.pp-slot');
      const slot = s ? (s.tagName === 'SELECT' ? s.value : s.dataset.slot) : '';
      if (!slot) continue;
      if (slots.includes(slot)) throw new Error(`Two plates are ${slot} - pick another letter for one of them`);
      slots.push(slot);
      colors[slot] = String((card.querySelector('.pp-name') || {}).value || '').trim();
    }
    colors.__slots = slots.filter(s => !/^Leaflet/.test(s));
    const leaflet = !!(document.getElementById('pp-leaflet') || {}).checked;
    colors.__leaflet = leaflet;
    const size = g('pp-size'); if (size) colors.__size = size;
    const count = g('pp-count');
    if (art.dataset.prod === '1') {
      await api('PUT', `/api/products/${encodeURIComponent(key)}`, { name, company: productCompanyOf(x.g) || job0.client || '', code: g('dz-code'), colors: count, ups: g('dz-ups'), leaflet });
      await api('PUT', `/api/products/${encodeURIComponent(key)}/plate-colors`, { name, colors, count });
    }
    Object.assign(out, { code: g('dz-code'), ups: g('dz-ups'), colors: count, leaflet, plate_size: size,
      plates: slots.map(s => colors[s] ? `${s} · ${colors[s]}` : s).join(' | ') });
  }
  let dieText = '';
  const sel = document.getElementById('dz-die');
  if (art.dataset.die === '1' && sel && !sel.disabled) {
    let dieId = sel.value === 'new' ? null : (parseInt(sel.value, 10) || null);
    if (sel.value === 'new') {
      const sz = g('dz-die-new');
      if (!sz) throw new Error('Type the new die\'s size');
      dieId = (await api('POST', '/api/dies', { size: sz })).id;
    }
    if (dieId && String(dieId) !== sel.dataset.was) await api('POST', `/api/dies/${dieId}/link`, { product_key: key, product_name: name });
    if (dieId) { await loadDies(true); dieText = productDiesOf(key).filter(d => d.link.status === 'current').map(dieLabel).join(', '); }
  }
  if (!dieText) dieText = productDiesOf(key).filter(d => d.link.status === 'current').map(dieLabel).join(', ');
  // Read from the product, not typed here: none on the product keeps what the job has.
  if (dieText) out.die = dieText;
  const sc = specialColorsText(productSpecialsFor(key));
  if (sc) out.special_colors = sc;
  await loadProductsMaster();
  _productPlatesCache.delete(key); _artworkSets.delete(key);
  return out;
}
// Artwork details from the job card (owner, 2026-12-22: "designer should be able to edit these details here in this job
// card ... there should be add button"): the Design window's artwork details and checks, for a job at any stage. Saving
// changes nothing else on the job; the designer's name goes beside CTP's.
function openArtworkModal(id) {
  const j = jobs.find(x => x.id === id);
  if (!j) return;
  if (j && oldProductWait(j.name, () => openArtworkModal(id), 'Check the connection and open it again.')) return;   // the product's details come from all its jobs
  if (!canDesign()) { notify('Only Design can change the artwork details.'); return; }
  // Out of Design, only someone who can edit job cards (owner, 2026-12-23: "designer can only edit them when the job is
  // at design stage - if they have to make a change they will do so in the Products tab").
  if (!isInDesign(j) && !canEditJob()) { notify('The artwork details change only while the job is with Design - change the product in the Products tab.'); return; }
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:620px;">
    <h2 style="margin:0 0 4px;">Artwork details &middot; E-${j.id}</h2>
    <div style="font-size:13px;font-weight:700;margin-bottom:10px;">${esc(j.name || '')}${j.client ? ` <span style="font-weight:500;color:var(--text2);">&middot; ${esc(j.client)}</span>` : ''}</div>
    ${designArtworkHtml(j, true)}
    <div class="form-group" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;"><label class="form-label" style="margin:0;">Designer - sign *</label>
      <select id="dz-designer" style="min-width:200px;"><option value="">Loading designers ...</option></select>
      <span style="font-size:11.5px;color:var(--text2);">Who checked it - the name shows beside CTP's on the job card.</span></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal(); openEdit(${j.id})">Cancel</button>
      <button class="btn bf-main" onclick="saveArtworkModal(${j.id})">Save</button>
    </div>
  </div>`);
  designFillDesigners(j.design || {});
  designArtworkFill(j);
}
async function saveArtworkModal(id) {
  const job0 = jobs.find(x => x.id === id) || {};
  const dSel = document.getElementById('dz-designer');
  const designerId = dSel && dSel.value ? Number(dSel.value) : null;
  if (dSel && +dSel.dataset.n > 0 && !designerId) { await alertDialog({ title: 'Pick the designer', message: 'Who checked it? The name shows beside CTP\'s on the job card.', kind: 'warn' }); return; }
  showSaving(true);
  try {
    const artwork = await designArtworkSave(job0);
    const updated = await api('POST', `/api/jobs/${id}/artwork`, { artwork: artwork || {}, designer_id: designerId });
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    closeModal(); render();
    notify(`E-${id}: artwork details saved`);
    openEdit(id);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// The Design Tasks designers list (the designers share one login): the one signed in there with their PIN, else the
// one who signed this job before, is picked.
async function designFillDesigners(d) {
  const sel = document.getElementById('dz-designer');
  if (!sel) return;
  let list = (typeof dt !== 'undefined' && Array.isArray(dt.designers) && dt.designers.length) ? dt.designers : null;
  let me = null;
  // A designer who entered their own PIN signs as themselves (the server keeps it so too).
  if (!list || (currentUser && currentUser.person_id)) {
    try { const r = await api('GET', '/api/design-tasks/designers'); list = r.designers || []; me = r.me_designer || null; } catch (e) { list = list || []; }
  }
  if (!document.body.contains(sel)) return;
  const who = me ? String(me.id) : (typeof dt !== 'undefined' && dt.who ? String(dt.who.id) : '');
  const pick = who || (d && d.designer_id ? String(d.designer_id) : '');
  sel.innerHTML = list.length
    ? '<option value="">- pick the designer -</option>' + list.map(x => `<option value="${x.id}" ${String(x.id) === pick ? 'selected' : ''}>${esc(x.name)}</option>`).join('')
    : '<option value="">No designers on the Design Tasks list</option>';
  sel.dataset.n = String(list.length);
  if (me) { sel.value = String(me.id); sel.disabled = true; sel.title = 'You - from your PIN'; }
}
async function saveDesign(id, send) {
  const changes = String((document.getElementById('dz-changes') || {}).value || '').trim();
  const job0 = jobs.find(x => x.id === id) || {};
  const verify = job0.job_type !== 'design_change';
  const verified = !!(document.getElementById('dz-verified') || {}).checked;
  const remarks = String((document.getElementById('dz-remarks') || {}).value || '').trim();
  const dSel = document.getElementById('dz-designer');
  const designerId = dSel && dSel.value ? Number(dSel.value) : null;
  if (send && dSel && +dSel.dataset.n > 0 && !designerId) { await alertDialog({ title: 'Pick the designer', message: 'Who is signing? The name prints in Designer - sign on the job card.', kind: 'warn' }); return; }
  if (send && !verify && !changes) { await alertDialog({ title: 'Write the artwork changes', message: 'They print on the job card before the CTP details.', kind: 'warn' }); return; }
  if (send && verify && !verified) { await alertDialog({ title: 'Tick that it is verified', message: 'A new product is checked by Design before CTP - tick "I have checked the artwork - verified".', kind: 'warn' }); return; }
  // Design sends to CTP only with the artwork details written (owner, 2026-12-28) - else the alarm and it stays.
  if (send) {
    const val = id => { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : String(el.value || '').trim() !== '') : null; };
    const gaps = [['pp-count', 'Colors'], ['dz-plates-qty', 'Plates'], ['dz-ups', 'UPS'], ['pp-size', 'Plate size'], ['dz-amma', 'Artworks & Matter Approval']]
      .filter(([el]) => val(el) === false).map(([, label]) => label);
    if (gaps.length) {
      extraAlarm();
      await alertDialog({ kind: 'warn', title: 'Fill the artwork details first', message: `Not written yet:\n\n• ${gaps.join('\n• ')}\n\nThe job goes to CTP only once these are filled.` });
      return;
    }
  }
  // The product's revision, typed by hand (owner, 2026-12-04).
  const pKey = productOfName(job0.name).key;
  const revEl = document.getElementById('dz-rev');
  const rev = revEl && !revEl.disabled ? Number(revEl.value) : null;
  if (rev !== null && (!Number.isInteger(rev) || rev < 1 || rev > 999)) { await alertDialog({ title: 'Revision is a number', message: 'Type how many times the artwork was revised - 1, 2, 3 ...', kind: 'warn' }); return; }
  if (send && !(await confirmDialog({ title: `Send E-${id} to CTP?`, message: 'Design is done. CTP gets the job, and the Store\'s Pending Stock too.', confirmText: 'Send to CTP' }))) return;
  showSaving(true);
  try {
    if (rev !== null && pKey && rev !== productRevisionOf(pKey)) {
      // The form as it is now goes into the history under the old number (owner, 2026-12-05). Up a revision: its reason
      // is the artwork changes written here (owner, 2026-12-07) - never asked for; none written is fine.
      const reason = changes;
      const g0 = productGroupFresh(pKey);
      await api('PUT', `/api/products/${encodeURIComponent(pKey)}/revision`, { name: productOfName(job0.name).name || job0.name, revision: rev, snapshot: g0 ? productSnapshot(g0) : {}, job_id: job0.job_type === 'design_change' ? id : null, reason });
      await loadProductsMaster();
    }
    // The artwork details: onto the product first (the Products tab), then onto this job card with the design.
    const artwork = await designArtworkSave(job0);
    const updated = await api('POST', `/api/jobs/${id}/design`, { changes, send, verified, remarks, designer_id: designerId, ...(artwork ? { artwork } : {}) });
    const idx = jobs.findIndex(x => x.id === id);
    if (idx >= 0) jobs[idx] = updated;
    closeModal(); render();
    notify(send ? `E-${id} sent to CTP` : (verify ? 'Design check saved' : 'Artwork changes saved'));
    // Sent: print the forms to staple with the job card (owner, 2026-12-04).
    if (send && pKey) {
      showSaving(false);
      const r = productRevisionOf(pKey);
      if (await confirmDialog({ title: `Print the forms?`, message: `"${updated.name || ''}" is Revision-${r}. Print its Artwork Specification Form${r > 1 ? ' and Destruction Form' : ''} to staple with the job card?`, confirmText: 'Print forms', cancelText: 'Later' })) printProductSheetByKey(pKey);
    }
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// The stage strip's Design pill: back to Design. A job past CTP goes back to CTP first (the usual way), then to Design.
async function moveJobToDesign(id) {
  const j = jobs.find(x => x.id === id);
  if (!j || isInDesign(j)) return;
  if (!canStageMoves()) { notify('Only Production Manager / Admin can move jobs back to Design.'); return; }
  // A New Job: straight to Design (as "Send to Design" does).
  if (isNewJob(j)) {
    if (!(await confirmDialog({ title: `Send Job E-${id} to Design?`, message: `"${j.name}" goes to the Design list; Design sends it on to CTP.`, confirmText: 'Send to Design' }))) return;
    showSaving(true);
    try {
      const updated = await api('POST', `/api/jobs/${id}/process-to-ctp`, { to_design: true });
      jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
      notify(`Job E-${id} sent to Design`);
      render();
    } catch (e) { notify('Error: ' + e.message); }
    showSaving(false);
    return;
  }
  if (!isCtpQueue(j)) {
    await moveJobToCtp(id);   // its own confirmation
    const j2 = jobs.find(x => x.id === id);
    if (!j2 || !isCtpQueue(j2)) return;
  } else if (!(await confirmDialog({ title: `Send Job E-${id} back to Design?`, message: `"${j.name}" leaves CTP and goes back to the Design list (and out of Pending Stock if its paper is not issued yet).`, confirmText: 'Back to Design' }))) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${id}/move-to-design`);
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    notify(`Job E-${id} sent back to Design`);
    render();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// The stage strip's New pill (owner, 2026-12-22): back to New Jobs - from CTP or Design. A job past CTP goes back to
// CTP first (the usual way, its own confirmation), then to New Jobs.
async function moveJobToNew(id) {
  const j = jobs.find(x => x.id === id);
  if (!j || (isNewJob(j) && !isInDesign(j))) return;
  if (!canStageMoves()) { notify('Only Production Manager / Admin can move jobs back to New Jobs.'); return; }
  // Its paper is out already: it cannot be a New Job again - said before anything moves (it used to go back to CTP
  // first and only then be refused there).
  if (j.issuance_status === 'issued') {
    await alertDialog({ title: 'Not to New Jobs', message: `Job E-${id} has its paper issued already, so it cannot go back to New Jobs. Send it back to CTP or Design instead.`, kind: 'warn' });
    return;
  }
  if (!isNewJob(j) && !isCtpQueue(j)) {
    await moveJobToCtp(id);
    const j2 = jobs.find(x => x.id === id);
    if (!j2 || !isCtpQueue(j2)) return;
  } else if (!(await confirmDialog({ title: `Send Job E-${id} back to New Jobs?`, message: `"${j.name}" leaves ${isInDesign(j) ? 'Design' : 'CTP'} and goes back to the New Jobs list, to be processed again.`, confirmText: 'Back to New Jobs' }))) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${id}/move-to-new`);
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    notify(`Job E-${id} sent back to New Jobs`);
    render();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// A production stage on a job that has not reached Printing yet.
function stagePillNotYet(id) {
  const j = jobs.find(x => x.id === id);
  notify(j && isCtpQueue(j) ? 'This job is at CTP - use Process to Printing (or the Stock step) first.' : 'This job has not reached CTP yet - process it first.');
}

// CTP -> Printing / Pending Stock. Called from the "Process to Printing"
// button on the CTP tab card. Advances the job past plate-making so the
// store keeper can issue paper and the Printing operator can start.
async function processJobFromCtp(id) {
  if (!canStageMoves()) { notify('Only Production Manager / Admin can process jobs out of CTP.'); return; }
  const j = jobs.find(x => x.id === id);
  if (!j || !isCtpQueue(j)) return;
  if (!(await ctpForwardDiffsOk(j))) return;
  const ok = await confirmDialog({
    title: `Process Job E-${id} to Printing?`,
    message: `Plates for "${j.name}" are done. The job will move to Pending Stock (waiting for paper) and be ready at the Printing stage once stock is issued.`,
    confirmText: 'Process to Printing',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${id}/process-from-ctp`);
    await loadProductsMaster();   // the product took this job's details
    const idx = jobs.findIndex(x => x.id === id);
    if (idx >= 0) jobs[idx] = updated;
    closeModal();
    render();
    notify(`Job E-${id} moved to Pending Stock / Printing`);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

async function issueStock(id, source) {
  const j = jobs.find(x => x.id === id);
  if (!j) return;
  if (!canIssueStock() && !(canIssuePatti() && pattiIssueRows(j).some(x => x.src === (source && source !== 'primary' ? source : '')))) { notify('Issuing stock is reserved for the store keeper (Admin or Store Manager).'); return; }
  // source='secondary' targets particulars.secondary_paper — used when
  // the PM configured a 2nd (fresh) paper source and its Pending Stock
  // tile is the one being clicked. Default 'primary' preserves every
  // existing call site (issueStock(id) still routes to the main paper).
  // 'third' = the 3rd paper, the same way as the 2nd.
  const src = source === 'secondary' || source === 'third' ? source : 'primary';
  const isExtra = src !== 'primary';
  const extraOrd = src === 'third' ? '3rd' : '2nd';
  const secondaryRef = (j.particulars || {})[src === 'third' ? 'third_paper' : 'secondary_paper'] || null;
  const anchorId = isExtra
    ? (secondaryRef && secondaryRef.inventory_item_id)
    : j.inventory_item_id;
  if (!anchorId) { notify(isExtra ? `This job has no ${extraOrd} paper set.` : 'This job has no paper picked — cannot issue stock.'); return; }
  const anchor = inventoryAll.find(i => i.id === anchorId);
  if (!anchor) { notify('Paper item missing from inventory.'); return; }
  const ps        = packetSize(anchor.paper_type);
  const unit      = packetUnitLabel(anchor.paper_type).toLowerCase();
  const packetsIn = isExtra
    ? parseFloat(secondaryRef && secondaryRef.packets)
    : parseFloat((j.particulars || {}).quantity_of_packets);
  if (!Number.isFinite(packetsIn) || packetsIn <= 0) {
    notify('Enter Quantity of Packets on the job before issuing stock — inventory is deducted in raw ' + unit + '.');
    return;
  }
  const totalNeedSheets = Math.round(packetsIn * ps);
  // Secondary side (fresh or offcut) — subtract any already-issued sheets
  // so a top-up popup shows the true remainder.
  let needSheets;
  if (isExtra) {
    const issued = parseInt(secondaryRef && secondaryRef.issued_sheets, 10) || 0;
    needSheets = Math.max(0, totalNeedSheets - issued);
    if (needSheets <= 0) { notify(`${extraOrd} paper already fully issued.`); return; }
  } else {
    // Any offcut sheets already auto-consumed at CTP forward reduce the
    // fresh need the store keeper sees here. Popup opens with the reduced
    // number so the "Issued: X / Y" tally is the fresh portion only.
    const preConsumed = (j.particulars || {}).offcut_pre_consumed || null;
    const preConsumedSheets = preConsumed && Number.isFinite(+preConsumed.total_sheets)
      ? Math.max(0, Math.round(+preConsumed.total_sheets)) : 0;
    // 2nd-paper packets (fresh or offcut) belong to the secondary tile —
    // subtract them from the primary popup's need so the store keeper only
    // issues (total − 2nd) here. A legacy auto-consumed 2nd paper is already
    // in preConsumedSheets (skip it here to avoid double-subtracting).
    // (The 3rd paper's packets come off the same way.)
    const freshSecSheets = ['secondary_paper', 'third_paper'].reduce((sum, key) => {
      const sec = (j.particulars || {})[key];
      if (!sec || !sec.inventory_item_id || secondaryInPreConsumed(j, key)) return sum;
      const secPackets = parseFloat(sec.packets);
      if (!Number.isFinite(secPackets) || secPackets <= 0) return sum;
      return sum + Math.round(secPackets * ps);
    }, 0);
    // Partial-issued jobs carry their remaining need on
    // partial_pending_sheets, but that is a snapshot from the last issuance
    // and goes stale when the job's paper requirement changes - so read it
    // through partialPendingSheets(), which caps it by what is really owed.
    const partial = partialPendingSheets(j);
    needSheets = partial > 0
      ? partial
      : Math.max(0, totalNeedSheets - preConsumedSheets - freshSecSheets);
    if (needSheets <= 0) {
      // Fully covered by offcut but the job is still sitting at 'pending'
      // (edge case where CTP-forward didn't flip status). Fire an empty-
      // splits issue-stock call so the server's auto-issue branch runs —
      // job jumps to Printing and off the store keeper's queue instead
      // of dead-ending on an unactionable notify.
      if (!(await confirmDialog({
        title: 'Auto-issue this job?',
        message: `Job E-${id} is fully covered by offcut (${preConsumedSheets} sheets already pre-consumed on CTP forward). Nothing left to issue from fresh — click Auto-issue to move it straight to Printing.`,
        confirmText: 'Auto-issue',
      }))) return;
      await sendIssueStock(id, [], null, src);
      return;
    }
  }
  // Group brands with any stock available. Zero-balance brands stay in
  // the popup so the store keeper can see them (row disabled), but a
  // group where EVERY brand is out is still a hard error.
  const members = paperGroupMembers(anchor);
  const totalAvail = members.reduce((a, x) => a + (x.current_balance || 0), 0);
  if (totalAvail <= 0) {
    notify('Every brand in this paper group is out of stock.');
    return;
  }
  // Always open the split popup — even for a single-brand group. Gives
  // the store keeper one canonical UI where they can over-issue (the
  // excess is routed to an offcut inventory bucket) or partial-issue
  // if needed. The one-row single-brand case is trivial to fill in.
  openIssueSplitPopup(j, anchor, members, needSheets, unit, src);
}

// Fire the /issue-stock POST with a splits payload and refresh state.
// Shared by the single-brand fast path and the split popup's Save button.
async function sendIssueStock(id, splits, challanNo, source, entryDate) {
  showSaving(true);
  try {
    const body = { splits, challan_no: challanNo || null };
    if (entryDate) body.entry_date = entryDate;
    if (source === 'secondary' || source === 'third') body.source = source;
    const updated = await api('POST', `/api/jobs/${id}/issue-stock`, body);
    const idx = jobs.findIndex(x => x.id === id);
    if (idx >= 0) jobs[idx] = updated;
    await Promise.all([loadInventory(), loadOffcutQueue()]);   // a cut's offcut waits in the Offcut queue now
    render();
    const total = splits.reduce((a, s) => a + (s.sheets || 0), 0);
    notify(`Stock issued · ${total.toLocaleString()} sheets deducted`);
  } catch (e) {
    notify('Error: ' + e.message);
  }
  showSaving(false);
}

// Popup for splitting an issuance across the brands in a paper group.
// Store keeper works in PACKETS (or REAMS depending on paper type) — the
// units the storeroom is physically organised by. The table shows
// packets per brand + the packets needed, and only converts to sheets
// when POSTing to /issue-stock (server still deducts by sheets).
//
// Live footer tallies "Issued X / Y" (in packets) and drives the Save
// button's enabled state:
//   * full         → total == need           (green banner)
//   * partial      → 0 < total < need        (amber banner)
//   * over-any-row → any row exceeds its cap (red banner, LOUD)
//   * over-total   → total > need            (red banner, LOUD)
// Save stays disabled while there's a validation problem so the store
// keeper knows exactly what to fix.
function openIssueSplitPopup(j, anchor, members, needSheets, unit, source) {
  // Persist source on the split table so saveSplitIssue can forward it
  // to sendIssueStock. Undefined defaults to 'primary'.
  const popupSource = source === 'secondary' || source === 'third' ? source : 'primary';
  const paperType = anchor.paper_type || '';
  const ps = packetSize(paperType);
  const unitLabel = packetUnitLabel(paperType); // "Packets" | "Reams"
  // Keep the true fractional value so a 2.5-packet need doesn't round
  // up to 3 in the header, the data-need-packets attribute, or the
  // "0 / N" footer tally. Round-tripped as float via parseFloat below.
  const needPacketsRaw = ps ? needSheets / ps : 0;
  const needPackets = Number.isInteger(needPacketsRaw) ? needPacketsRaw : +needPacketsRaw.toFixed(2);
  const rows = [...members].sort((a, b) => (b.current_balance || 0) - (a.current_balance || 0));
  // Single-brand pre-fill: keeps the old fast-path UX. If the group has
  // only one brand, pre-populate its Issue field with min(need, avail) so
  // the store keeper can click Issue Stock immediately when they want
  // the exact need — or adjust up for an intentional over-issue.
  // Same as Stock Out (Bulk) (owner, 2026-10-16): the job's whole need is
  // filled in - the job's OWN brand (anchor) first, then the others by
  // stock, highest first; whatever stock can't cover goes on the job's
  // brand. Short of stock, that row shows red and Issue Stock stays off
  // (nothing is issued) until stock is in or the numbers are lowered.
  // (Filling the most-stocked brand first put a PENDO job's need on NINGBO.)
  const preSheets = new Map();
  {
    const fillOrder = [...rows.filter(r => r.id === anchor.id), ...rows.filter(r => r.id !== anchor.id)];
    let left = needSheets;
    for (const it of fillOrder) {
      const take = Math.max(0, Math.min(left, it.current_balance || 0));
      if (take > 0) { preSheets.set(it.id, take); left -= take; }
    }
    if (left > 0 && fillOrder.length) preSheets.set(fillOrder[0].id, (preSheets.get(fillOrder[0].id) || 0) + left);
  }
  const preOf = (id) => {
    const p = ps ? (preSheets.get(id) || 0) / ps : 0;
    return p > 0 ? String(Number.isInteger(p) ? p : +p.toFixed(2)) : '';
  };
  const rowHtml = rows.map((it) => {
    const balSheets  = it.current_balance || 0;
    // Available packets: show the true fractional value so a partial
    // (e.g. 40 sheets on a 100-per-packet board) shows as 0.4, not 0.
    const balPacketsRaw = balSheets / ps;
    const balPackets = Number.isInteger(balPacketsRaw) ? balPacketsRaw : +balPacketsRaw.toFixed(2);
    const brandTxt = it.brand ? esc(it.brand) : '<span style="color:var(--text3);font-style:italic;">no brand</span>';
    const availNote = balSheets > 0
      ? `${balPackets.toLocaleString()} <span style="color:var(--text3);font-size:11px;">(${balSheets.toLocaleString()} sheets)</span>`
      : `<span style="color:var(--text3);">0</span>`;
    const preFillValue = preOf(it.id);
    // Exact sheets of the fill, used on save while the box is unchanged (see boxSheets).
    const preExact = preSheets.get(it.id) ? ` data-fill-sheets="${preSheets.get(it.id)}" data-fill-shown="${esc(preFillValue)}"` : '';
    return `
      <tr class="split-row ${balSheets <= 0 ? 'split-row-out' : ''}">
        <td style="text-transform:uppercase;letter-spacing:0.02em;font-weight:600;">${brandTxt}</td>
        <td class="split-avail">${availNote}</td>
        <td>
          <input type="number" class="split-qty" min="0" max="${balPackets}" step="any"
                 data-item-id="${it.id}" data-avail-packets="${balPackets}" data-avail-sheets="${balSheets}"
                 value="${preFillValue}" placeholder="0"${preExact}
                 oninput="recomputeSplitFooter()">
        </td>
      </tr>`;
  }).join('');
  openModal(`
    <div class="modal modal-wide" onclick="event.stopPropagation()" style="max-width: 640px;">
      <h2>Issue Stock · Job E-${j.id}</h2>
      <div style="font-size:13px;color:var(--text2);margin-bottom:14px;">
        <b>${esc(j.name)}</b> &middot; needs <b>${needPackets.toLocaleString()} ${unitLabel.toLowerCase()}</b>
        <span style="color:var(--text3);">(${needSheets.toLocaleString()} sheets)</span>
        &middot; ${esc(paperGroupLabel(anchor))}
      </div>
      ${anchor.is_offcut ? '' /* offcut issuance: no Challan No. (owner, 2026-11-11) */ : `<div class="form-group" style="margin-bottom:12px;">
        <label class="form-label">Challan No. <span style="font-weight:400;color:var(--text2);">(optional)</span></label>
        <input type="text" id="split-challan" placeholder="e.g. CH-2026-042" style="width:100%;box-sizing:border-box;">
      </div>`}
      ${stockEntryDateHtml('split-date')}
      <table class="split-table"
             data-need-packets="${needPackets}"
             data-packet-size="${ps}"
             data-unit-label="${esc(unitLabel)}"
             data-source="${esc(popupSource)}">
        <thead>
          <tr>
            <th>Brand</th>
            <th style="text-align:right;">Available (${unitLabel.toLowerCase()})</th>
            <th style="width:140px;">Issue (${unitLabel.toLowerCase()})</th>
          </tr>
        </thead>
        <tbody>${rowHtml}</tbody>
      </table>
      <div class="split-footer" id="split-footer">
        <div class="split-footer-msg" id="split-footer-msg">Issued: 0 / ${needPackets.toLocaleString()} ${unitLabel.toLowerCase()}</div>
      </div>
      <div class="modal-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn bf-stockout" id="split-save-btn" disabled onclick="saveSplitIssue(${j.id})">Issue Stock</button>
      </div>
    </div>`);
  recomputeSplitFooter();
}

// Live footer state — called from each input's oninput. Reads packets
// per row (not sheets); drives Save enabled/disabled and the banner
// colour. Invalid rows (over a brand's cap) get their own visible red
// border AND paint the footer red so the error can't be missed.
function recomputeSplitFooter() {
  const table = document.querySelector('.split-table');
  if (!table) return;
  // parseFloat, not parseInt — needPackets may be fractional (e.g. 2.5)
  // and parseInt would silently truncate to 2, breaking the "0.5 still
  // pending" tally and the full/partial banner colour.
  const needPackets = parseFloat(table.dataset.needPackets) || 0;
  const unitLabel   = (table.dataset.unitLabel || 'Packets').toLowerCase();
  const qtyInputs = [...table.querySelectorAll('.split-qty')];
  let total = 0;
  let anyPositive = false;
  let anyRowOver  = false;   // one or more rows exceeds its available cap
  let anyBadInput = false;   // NaN / negative / non-integer entry
  for (const inp of qtyInputs) {
    const row = inp.closest('tr');
    row.classList.remove('split-row-over');
    if (inp.value === '') continue;
    const n = parseFloat(inp.value);
    if (!Number.isFinite(n) || n < 0) { anyBadInput = true; continue; }
    const cap = parseFloat(inp.dataset.availPackets) || 0;
    if (n > cap + 1e-9) {
      anyRowOver = true;
      row.classList.add('split-row-over');
      // Still add to total so the footer reflects what the store keeper
      // TYPED — otherwise it looks like the row was silently ignored.
      total += n;
      anyPositive = true;
      continue;
    }
    if (n > 0) { total += n; anyPositive = true; }
  }
  const footer = document.getElementById('split-footer');
  const msg    = document.getElementById('split-footer-msg');
  const btn    = document.getElementById('split-save-btn');
  // Float-tolerant compare — needPackets can be fractional (e.g. 2.5)
  // and typed inputs may round-trip through the browser with the odd
  // trailing epsilon; strict === would misclassify a valid match.
  const EPS = 1e-9;
  const overTotal = total > needPackets + EPS;
  const equalTotal = Math.abs(total - needPackets) < EPS;
  const underTotal = total < needPackets - EPS;
  // Over-total is now a HARD error too (owner rule: extra issuance is
  // no longer allowed — store keeper must reduce the numbers before
  // Save can fire). Message stays "Over by N" so the store keeper
  // sees exactly how much to shave off. Same three conditions block
  // Save: bad input, over-any-row (can't pull more than a brand's
  // balance), and over-total (exceeds the job's need).
  const isError = anyBadInput || anyRowOver || overTotal;
  footer.classList.toggle('split-footer-full',    !isError && !overTotal && equalTotal && anyPositive);
  footer.classList.toggle('split-footer-partial', !isError && !overTotal && anyPositive && underTotal);
  footer.classList.toggle('split-footer-warn',    !isError && overTotal);
  footer.classList.toggle('split-footer-over',    isError);
  const totalStr = `${total.toLocaleString()} / ${needPackets.toLocaleString()} ${unitLabel}`;
  if (anyRowOver) {
    msg.innerHTML = `<span class="split-footer-icon">&#9888;</span> One or more brands exceed their available stock — reduce the highlighted rows. <span class="split-footer-tally">Issued: ${totalStr}</span>`;
  } else if (anyBadInput) {
    msg.innerHTML  = `<span class="split-footer-icon">&#9888;</span> Enter a positive number in each row. <span class="split-footer-tally">Issued: ${totalStr}</span>`;
  } else if (overTotal) {
    const overAmt = +(total - needPackets).toFixed(2);
    msg.innerHTML  = `<span class="split-footer-icon">&#9888;</span> Over by ${overAmt.toLocaleString()} ${unitLabel} — extra issuance is not allowed. Reduce the numbers to match the need before saving. <span class="split-footer-tally">Issued: ${totalStr}</span>`;
  } else if (equalTotal && anyPositive) {
    msg.textContent = `Issued: ${totalStr} · full`;
  } else if (anyPositive) {
    // Round to 2dp so a 0.30000000004 residual reads as "0.3", not
    // "0.30000000004".
    const remaining = Math.max(0, needPackets - total);
    const remStr = Number.isInteger(remaining) ? remaining.toLocaleString() : (+remaining.toFixed(2)).toLocaleString();
    msg.textContent = `Issued: ${totalStr} · ${remStr} ${unitLabel} still pending`;
  } else {
    msg.textContent = `Issued: 0 / ${needPackets.toLocaleString()} ${unitLabel}`;
  }
  btn.disabled = isError || !anyPositive;
}

async function saveSplitIssue(jobId) {
  const table = document.querySelector('.split-table');
  if (!table) return;
  const ps = parseInt(table.dataset.packetSize, 10) || 100;
  // Convert packet input back to sheets for the server — the /issue-stock
  // endpoint deducts by sheets. Same math the single-brand fast path uses
  // (sheets = packets × packetSize).
  const splits = [...table.querySelectorAll('.split-qty')]
    .map(inp => ({
      item_id: parseInt(inp.dataset.itemId, 10),
      packets: parseFloat(inp.value),
      sheets: boxSheets(inp, ps),   // exact sheets when the app filled it
    }))
    .filter(s => Number.isFinite(s.item_id) && Number.isFinite(s.packets) && s.packets > 0)
    .map(s => ({ item_id: s.item_id, sheets: s.sheets }));
  if (!splits.length) { notify('Enter at least one brand quantity.'); return; }
  const chIn = document.getElementById('split-challan');
  const challanNo = chIn ? ((chIn.value || '').trim() || null) : null;
  const entryDate = await readStockEntryDate('split-date');
  if (entryDate === false) return;
  const source = table.dataset.source === 'secondary' || table.dataset.source === 'third' ? table.dataset.source : 'primary';
  closeModal();
  await sendIssueStock(jobId, splits, challanNo, source, entryDate);
}

// Request extra packets for an already-issued job. The job stays in its
// current stage; a pending entry appears in Inventory → Pending Stock for
// the store keeper to Approve (extra deduction) or Reject (no change).
async function openPacketsTopup(id, paper) {
  const j = jobs.find(x => x.id === id);
  if (!j) return;
  if (j.issuance_status !== 'issued') { notify('Top-ups are only for jobs whose stock is already issued.'); return; }
  const ref = paper ? { paper } : {};
  const it = topupItem(j, ref);
  const unit = it ? packetUnitLabel(it.paper_type).toLowerCase() : 'packets';
  const qtyStr = await promptDialog({
    title: `Request extra packets · ${topupOrd(ref)} · Job E-${id}`,
    message: `How many EXTRA ${unit} of the ${topupOrd(ref)}${it ? ' (' + paperGroupLabel(it) + ')' : ''} do you need for this running job?\nThe store keeper will approve or reject it from Inventory → Pending Stock.`,
    placeholder: 'e.g. 5',
    confirmText: 'Send request',
  });
  if (qtyStr === null) return;
  const qty = parseFloat(qtyStr);
  if (!Number.isFinite(qty) || qty <= 0) { notify('Enter a positive number.'); return; }
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${id}/packets-topup`, { qty, ...ref });
    const idx = jobs.findIndex(x => x.id === id); if (idx >= 0) jobs[idx] = updated;
    closeModal();
    render();
    notify(`Request sent · +${qty} ${unit} pending store-keeper approval`);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

async function approvePacketsTopup(jobId, topupId) {
  if (!canIssueStock()) { notify('Only the store keeper can approve top-ups.'); return; }
  const j = jobs.find(x => x.id === jobId);
  if (!j) return;
  const t = packetTopups(j).find(x => String(x.id) === String(topupId));
  if (!t) return;
  const it = topupItem(j, t);
  const unit = it ? packetUnitLabel(it.paper_type).toLowerCase() : 'packets';
  const ps = it ? packetSize(it.paper_type) : 100;
  const sheets = Math.round(parseFloat(t.qty) * ps);
  const ok = await confirmDialog({
    title: `Approve +${t.qty} ${unit} (${topupOrd(t)}) for Job E-${jobId}?`,
    message: `This will deduct ${sheets.toLocaleString()} sheets from inventory as a top-up.`,
    confirmText: 'Approve & deduct',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${jobId}/packets-topup/${encodeURIComponent(topupId)}/approve`);
    const idx = jobs.findIndex(x => x.id === jobId); if (idx >= 0) jobs[idx] = updated;
    await loadInventory();
    render();
    notify(`Approved · ${sheets.toLocaleString()} sheets deducted`);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// PM / admin decides where over-issued sheets go. Server routes:
//   use    → creates an approved packet top-up on the job (no inventory movement)
//   offcut → credits the matching offcut item (what the old auto behaviour did)
//   return → logs "sent back"; store keeper handles the physical return manually
async function decideOverIssue(jobId, decision) {
  if (decision === 'ignore' && !(isSuperAdmin() || hasPerm('job_btn_over_issue_ignore'))) { notify('Ignore is not on for your role.'); return; }
  if (decision !== 'ignore' && !(isSuperAdmin() || hasPerm('job_btn_over_issue'))) {
    notify('Only admin / production manager can decide over-issued sheets.');
    return;
  }
  const j = jobs.find(x => x.id === jobId);
  if (!j) return;
  const p = overIssuePending(j);
  if (!p) { notify('No pending over-issue on this job.'); return; }
  const pkts = p.total_packets;
  const pktsStr = (typeof pkts === 'number')
    ? (Number.isInteger(pkts) ? pkts.toString() : pkts.toFixed(2))
    : String(pkts || '');
  const unit = p.unit || 'packets';
  const labels = { use: 'Use in job', offcut: 'Send as Offcut', return: 'Send to Store', ignore: 'Ignore' };
  const messages = {
    use: `The extra ${pktsStr} ${unit} become part of Job E-${jobId}'s paper - added to its packets. No stock moves: the sheets already went out to this job.`,
    offcut: `The extra ${pktsStr} ${unit} go to the Offcut queue tagged OFFCUT. They come into stock (Stock In) once the store accepts them - or the PM issues them to another job.`,
    return: `The extra ${pktsStr} ${unit} go to the Offcut / Returns queue as a return. They come back into the same paper once the store accepts them (Returns report, not Stock In).`,
    ignore: `The warning is cleared and nothing else happens: no stock moves and nothing is added to Job E-${jobId} (e.g. the extra ${pktsStr} ${unit} was already put into offcut by hand). It is written in the job's History.`,
  };
  const ok = await confirmDialog({
    title: `${labels[decision]} · ${pktsStr} ${unit}?`,
    message: messages[decision],
    confirmText: labels[decision],
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${jobId}/over-issue/decide`, { decision });
    const idx = jobs.findIndex(x => x.id === jobId); if (idx >= 0) jobs[idx] = updated;
    if (decision === 'offcut' || decision === 'return') await loadOffcutQueue();
    render();
    notify(`Over-issue decision recorded — ${labels[decision]}`);
  } catch (e) { notify('Error: ' + (e.message || String(e))); }
  showSaving(false);
}

async function rejectPacketsTopup(jobId, topupId) {
  if (!canIssueStock()) { notify('Only the store keeper can reject top-ups.'); return; }
  const j = jobs.find(x => x.id === jobId);
  if (!j) return;
  const t = packetTopups(j).find(x => String(x.id) === String(topupId));
  if (!t) return;
  const ok = await confirmDialog({
    title: `Reject +${t.qty} packets request for Job E-${jobId}?`,
    message: 'No inventory will be deducted. The request will be marked rejected.',
    confirmText: 'Reject',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${jobId}/packets-topup/${encodeURIComponent(topupId)}/reject`);
    const idx = jobs.findIndex(x => x.id === jobId); if (idx >= 0) jobs[idx] = updated;
    render();
    notify('Request rejected');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

async function toggleBlock(id) {
  const j = jobs.find(x=>x.id===id);
  if (!j) return;
  // Same gap as moveToStage(): the Block/Unblock control renders for
  // every role — only the server (requireJobsWriter, same /stage route)
  // rejects a non-writer. Guard here so they don't get prompted for a
  // reason only to have it fail server-side.
  if (!canBlockJob()) { notify('Only Production Manager / Admin can block or unblock a job.'); return; }
  const si = j.stage_index || 0;
  const currentlyBlocked = isBlocked(j);
  const action = currentlyBlocked ? 'Unblock' : 'Block';
  const reason = await promptDialog({
    title: `${action} this job`,
    message: 'Add a reason (optional).',
    placeholder: 'e.g. waiting on plate, customer hold, etc.',
    confirmText: action,
  });
  if (reason === null) return;
  const time = fmtDMYT(new Date());
  const by = STAGES[si];
  const stages = { ...(j.stages||{}) };
  const log = [...(j.log||[])];
  const newStatus = currentlyBlocked ? 'active' : 'blocked';
  stages[si] = { ...(stages[si]||{}), status: newStatus, notes: reason, by, time };
  log.push({ stage: STAGES[si], status: newStatus, notes: reason || (currentlyBlocked?'Unblocked':'Blocked'), by, time });
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${id}/stage`, { stage_index: si, stages, log });
    jobs = jobs.map(x => x.id===id ? {...x,...updated} : x);
    notify(currentlyBlocked ? 'Unblocked' : 'Blocked'); render();
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

