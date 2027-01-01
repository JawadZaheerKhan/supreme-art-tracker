// ── Outward Gate Pass (owner, 2026-12-29) ──────────────────────────────────────────────────────────────────────────
// The owner's paper form, kept simple ("i dont want a complex system i want simple"): a Gate Pass button (on the Jobs
// page, like the Dispatch Note) makes a pass - Outward No. OGP-0001, OGP-0002 ... (its own running number), date and
// time, Issued To, Driver / Carrier, Vehicle No., Category, Purpose, Department, Requested By, Returnable Yes / No, up
// to 10 lines (Description, DC No., Qty, Unit, Remarks) and up to 4 photos (the loaded vehicle, a weighbridge slip) -
// and prints it on one A4: Gate Copy (top half) and Receiver Copy (bottom). Prepared By is the one who made it.
// The Gate Pass Register (Reports) lists them. A Returnable pass is Pending until all of it is back: each return is an
// entry (the date, a note, and how much of each line came back - part returns, owner 2026-12-29), and the pass is
// Part returned until every line is back. Nothing here touches stock or jobs.
// Later the ERP may make passes through this too (one register, one format - owner, 2026-12-29); not built yet.
//
// Who may do what (Access Register):
//   job_btn_gate_pass        - Jobs: the Gate Pass button - make a pass, edit one, print it again, add / remove photos
//   rpt_gate_pass_register   - Reports: the Gate Pass Register (see and print)
//   gate_pass_btn_return     - the register's Return (and Undo of the last return); they also get the late alert
//   Delete                   - Super Admin only
'use strict';

module.exports = function registerGatePassRoutes(app, deps) {
  const { getDb, dbReady, logAudit, userHasBtn, userHasRole, requireAuth } = deps;

  const isSA = u => userHasRole(u, 'super_admin');
  const canMake = u => isSA(u) || userHasBtn(u, 'job_btn_gate_pass');
  const canSee = u => canMake(u) || userHasBtn(u, 'rpt_gate_pass_register', 'view');
  const canReturn = u => isSA(u) || userHasBtn(u, 'gate_pass_btn_return');
  const actor = req => String((req.user && req.user.name) || (req.user && req.user.email) || 'Someone');
  const txt = (v, max = 200) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const isoDate = v => { const s = String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) ? s : ''; };
  const hhmm = v => { const s = String(v || '').trim(); return /^\d{2}:\d{2}$/.test(s) ? s : ''; };
  const CATEGORIES = ['Finished Goods', 'Store Material', 'Waste / Scrap', 'Samples', 'Repair / Service', 'Other'];
  const passNo = id => 'OGP-' + String(parseInt(id, 10) || 0).padStart(4, '0');
  const MAX_PHOTOS = 4;
  const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;   // the page shrinks each photo to ~1200 px first (~150 KB)
  const num = v => { const n = Number(String(v == null ? '' : v).replace(/,/g, '').trim()); return isFinite(n) ? n : NaN; };
  const r3 = n => Math.round(n * 1000) / 1000;

  // Made on first use (a new table never waits for the start-up schema - it only runs when its version changes).
  let schemaReady = null;
  function ensureSchema() {
    if (!schemaReady) schemaReady = (async () => {
      await dbReady;
      const sql = getDb();
      await sql`
        CREATE TABLE IF NOT EXISTS gate_passes (
          id             SERIAL PRIMARY KEY,
          pass_date      TEXT NOT NULL,
          pass_time      TEXT NOT NULL DEFAULT '',
          issued_to      TEXT NOT NULL DEFAULT '',
          driver         TEXT NOT NULL DEFAULT '',
          vehicle        TEXT NOT NULL DEFAULT '',
          category       TEXT NOT NULL DEFAULT '',
          category_other TEXT NOT NULL DEFAULT '',
          returnable     BOOLEAN NOT NULL DEFAULT false,
          expected_back  TEXT,
          items          JSONB NOT NULL DEFAULT '[]'::jsonb,
          prepared_by    TEXT NOT NULL DEFAULT '',
          returned_on    TEXT,
          returned_note  TEXT NOT NULL DEFAULT '',
          returned_by    TEXT,
          returned_at    TIMESTAMPTZ,
          created_at     TIMESTAMPTZ DEFAULT NOW(),
          updated_at     TIMESTAMPTZ DEFAULT NOW(),
          deleted_at     TIMESTAMPTZ,
          deleted_by     TEXT
        )`;
      // Part returns, Purpose / Department / Requested By (owner, 2026-12-29).
      await sql`ALTER TABLE gate_passes ADD COLUMN IF NOT EXISTS returns JSONB NOT NULL DEFAULT '[]'::jsonb`;
      await sql`ALTER TABLE gate_passes ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT ''`;
      await sql`ALTER TABLE gate_passes ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT ''`;
      await sql`ALTER TABLE gate_passes ADD COLUMN IF NOT EXISTS requested_by TEXT NOT NULL DEFAULT ''`;
      // Photos: the loaded vehicle, a weighbridge slip ... kept as a shrunk JPEG (like the station voice notes).
      await sql`
        CREATE TABLE IF NOT EXISTS gate_pass_photos (
          id         SERIAL PRIMARY KEY,
          pass_id    INTEGER NOT NULL,
          data       TEXT NOT NULL,
          by_name    TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ DEFAULT NOW(),
          deleted_at TIMESTAMPTZ
        )`;
      await sql`CREATE INDEX IF NOT EXISTS gate_pass_photos_pass ON gate_pass_photos (pass_id) WHERE deleted_at IS NULL`;
    })().catch(e => { schemaReady = null; throw e; });
    return schemaReady;
  }

  // An item's Qty as a number. A pass made before the Unit column may have "350 kg" in Qty: 350 and unit kg.
  function normItem(x) {
    const it = { desc: txt(x && x.desc, 300), dc_no: txt(x && x.dc_no, 60), qty: x && x.qty, unit: txt(x && x.unit, 30), remarks: txt(x && x.remarks, 200) };
    const s = String(it.qty == null ? '' : it.qty).trim();
    const m = s.match(/^([\d.,]+)\s*(.*)$/);
    if (m && !isNaN(num(m[1]))) { it.qty = num(m[1]); if (!it.unit && m[2]) it.unit = txt(m[2], 30); }
    else it.qty = s;   // not a number (an old pass): shown as written
    return it;
  }
  // How much of each line has come back, from the return entries.
  function backByLine(p) {
    const back = (p.items || []).map(() => 0);
    for (const r of (Array.isArray(p.returns) ? p.returns : [])) for (const l of (r.lines || [])) if (back[l.i] != null) back[l.i] = r3(back[l.i] + (Number(l.qty) || 0));
    return back;
  }
  // Every line back? (A line with no number for Qty counts as back once any return names it.)
  function allBack(p) {
    const back = backByLine(p);
    return (p.items || []).every((it, i) => typeof it.qty === 'number' ? back[i] >= it.qty - 1e-9 : back[i] > 0);
  }
  const out = (r, photos) => {
    if (!r) return r;
    const items = (Array.isArray(r.items) ? r.items : []).map(normItem);
    const p = { ...r, no: passNo(r.id), items, returns: Array.isArray(r.returns) ? r.returns : [] };
    p.back = backByLine(p);
    p.photos = photos || [];
    return p;
  };
  async function photoIds(sql, ids) {
    const m = new Map();
    if (!ids.length) return m;
    for (const r of await sql`SELECT id, pass_id FROM gate_pass_photos WHERE pass_id = ANY(${ids}) AND deleted_at IS NULL ORDER BY id`) {
      if (!m.has(r.pass_id)) m.set(r.pass_id, []);
      m.get(r.pass_id).push(r.id);
    }
    return m;
  }
  async function readOne(sql, id) {
    const [p] = await sql`SELECT * FROM gate_passes WHERE id = ${id} AND deleted_at IS NULL`;
    if (!p) return null;
    return out(p, (await photoIds(sql, [id])).get(id) || []);
  }
  // The pass's Returned date / by / note follow its return entries: set when the last line is back, else empty.
  async function syncReturned(sql, id) {
    const p = await readOne(sql, id);
    const last = p.returns[p.returns.length - 1];
    const done = p.returnable && p.returns.length && allBack(p);
    await sql`UPDATE gate_passes SET returned_on = ${done ? last.on : null}, returned_note = ${done ? (last.note || '') : ''},
      returned_by = ${done ? last.by : null}, returned_at = ${done ? last.at : null} WHERE id = ${id}`;
    return readOne(sql, id);
  }

  // The form's fields, checked. A wrong one -> { error }.
  function fields(b) {
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 10).map(x => ({
      desc: txt(x && x.desc, 300), dc_no: txt(x && x.dc_no, 60), qty: txt(x && x.qty, 40), unit: txt(x && x.unit, 30), remarks: txt(x && x.remarks, 200),
    })).filter(x => x.desc || x.dc_no || x.qty || x.unit || x.remarks);
    const f = {
      pass_date: isoDate(b.pass_date), pass_time: hhmm(b.pass_time), issued_to: txt(b.issued_to), driver: txt(b.driver, 100),
      vehicle: txt(b.vehicle, 60), category: CATEGORIES.includes(b.category) ? b.category : '', category_other: txt(b.category_other, 100),
      returnable: b.returnable === true, expected_back: isoDate(b.expected_back) || null, items,
      purpose: txt(b.purpose, 300), department: txt(b.department, 80), requested_by: txt(b.requested_by, 100),
    };
    if (!f.pass_date) return { error: 'Pick the date.' };
    if (!f.issued_to) return { error: 'Write who it is issued to (the receiver / client).' };
    if (!f.category) return { error: 'Pick the category.' };
    if (!items.length) return { error: 'Write at least one item going out.' };
    if (items.some(x => !x.desc)) return { error: 'Every line needs its Description of goods.' };
    for (const x of items) {
      const n = num(x.qty);
      if (!x.qty || isNaN(n) || n <= 0) return { error: `Write the Qty of "${x.desc}" as a number (the unit goes in Unit).` };
      x.qty = r3(n);
    }
    if (f.category !== 'Other') f.category_other = '';
    if (!f.returnable) f.expected_back = null;
    if (f.expected_back && f.expected_back < f.pass_date) return { error: 'Expected back by cannot be before the day it goes out.' };
    return f;
  }
  const say = p => `${passNo(p.id)} to ${p.issued_to} (${p.category}${p.returnable ? ', returnable' : ''}; ${(p.items || []).length} line${(p.items || []).length === 1 ? '' : 's'})`;

  app.get('/api/gate-passes', requireAuth, async (req, res) => {
    try {
      if (!canSee(req.user)) return res.status(403).json({ error: 'Not allowed - Gate Pass Register access required' });
      await ensureSchema();
      const sql = getDb();
      const rows = await sql`SELECT * FROM gate_passes WHERE deleted_at IS NULL ORDER BY id DESC`;
      const ph = await photoIds(sql, rows.map(r => r.id));
      res.json({ rows: rows.map(r => out(r, ph.get(r.id))), categories: CATEGORIES });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.get('/api/gate-passes/:id(\\d+)', requireAuth, async (req, res) => {
    try {
      if (!canSee(req.user)) return res.status(403).json({ error: 'Not allowed - Gate Pass Register access required' });
      await ensureSchema();
      const p = await readOne(getDb(), parseInt(req.params.id, 10) || 0);
      if (!p) return res.status(404).json({ error: 'That gate pass is not there.' });
      res.json(p);
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.post('/api/gate-passes', requireAuth, async (req, res) => {
    try {
      if (!canMake(req.user)) return res.status(403).json({ error: 'Not allowed - Gate Pass access required' });
      await ensureSchema();
      const f = fields(req.body || {});
      if (f.error) return res.status(400).json({ error: f.error });
      const sql = getDb();
      const [p] = await sql`INSERT INTO gate_passes (pass_date, pass_time, issued_to, driver, vehicle, category, category_other, returnable, expected_back, items, prepared_by, purpose, department, requested_by)
        VALUES (${f.pass_date}, ${f.pass_time}, ${f.issued_to}, ${f.driver}, ${f.vehicle}, ${f.category}, ${f.category_other}, ${f.returnable}, ${f.expected_back},
          ${JSON.stringify(f.items)}::jsonb, ${actor(req)}, ${f.purpose}, ${f.department}, ${f.requested_by}) RETURNING *`;
      await logAudit(sql, req, { action: 'gate_pass.create', entityType: 'gate_pass', entityId: p.id, summary: `Gate Pass: made ${say(p)}` });
      res.json(out(p, []));
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.put('/api/gate-passes/:id(\\d+)', requireAuth, async (req, res) => {
    try {
      if (!canMake(req.user)) return res.status(403).json({ error: 'Not allowed - Gate Pass access required' });
      await ensureSchema();
      const sql = getDb();
      const id = parseInt(req.params.id, 10) || 0;
      const was = await readOne(sql, id);
      if (!was) return res.status(404).json({ error: 'That gate pass is gone - refresh.' });
      const f = fields(req.body || {});
      if (f.error) return res.status(400).json({ error: f.error });
      // Lines that have come back (part or all) stay: their Qty cannot go under what came back.
      if (f.returnable && was.returns.length) {
        for (let i = 0; i < was.items.length; i++) {
          if (!(was.back[i] > 0)) continue;
          if (!f.items[i]) return res.status(400).json({ error: `Line ${i + 1} (${was.items[i].desc}) has come back - it cannot be taken off. Undo its return first.` });
          if (f.items[i].qty < was.back[i]) return res.status(400).json({ error: `Line ${i + 1}: ${was.back[i]} came back - its Qty cannot be less than that.` });
        }
      }
      // Made not returnable: it is not waiting for anything any more (its returns are cleared).
      await sql`UPDATE gate_passes SET pass_date = ${f.pass_date}, pass_time = ${f.pass_time}, issued_to = ${f.issued_to}, driver = ${f.driver},
          vehicle = ${f.vehicle}, category = ${f.category}, category_other = ${f.category_other}, returnable = ${f.returnable}, expected_back = ${f.expected_back},
          items = ${JSON.stringify(f.items)}::jsonb, purpose = ${f.purpose}, department = ${f.department}, requested_by = ${f.requested_by}, updated_at = NOW(),
          returns = CASE WHEN ${f.returnable} THEN returns ELSE '[]'::jsonb END
        WHERE id = ${id}`;
      let p = await readOne(sql, id);
      // A pass marked returned the old way (no entries) stays returned while it stays returnable.
      if (p.returns.length || !f.returnable) p = await syncReturned(sql, id);
      await logAudit(sql, req, { action: 'gate_pass.update', entityType: 'gate_pass', entityId: id, summary: `Gate Pass: edited ${say(was)} → ${say(p)}` });
      res.json(p);
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  // A return: { returned_on, note, lines: [{ i, qty }] } - how much of each line came back (part or all).
  // { undo: true } takes the last return off.
  app.post('/api/gate-passes/:id(\\d+)/return', requireAuth, async (req, res) => {
    try {
      if (!canReturn(req.user)) return res.status(403).json({ error: 'Not allowed - Mark Returned access required' });
      await ensureSchema();
      const sql = getDb();
      const id = parseInt(req.params.id, 10) || 0;
      const b = req.body || {};
      const was = await readOne(sql, id);
      if (!was) return res.status(404).json({ error: 'That gate pass is gone - refresh.' });
      if (!was.returnable) return res.status(400).json({ error: 'This gate pass is not returnable.' });
      let p;
      if (b.undo === true) {
        if (was.returns.length) {
          const last = was.returns[was.returns.length - 1];
          await sql`UPDATE gate_passes SET returns = ${JSON.stringify(was.returns.slice(0, -1))}::jsonb, updated_at = NOW() WHERE id = ${id}`;
          p = await syncReturned(sql, id);
          await logAudit(sql, req, { action: 'gate_pass.return_undo', entityType: 'gate_pass', entityId: id, summary: `Gate Pass: ${passNo(id)} - the return of ${last.on} undone` });
        } else {   // marked returned before part returns
          await sql`UPDATE gate_passes SET returned_on = NULL, returned_note = '', returned_by = NULL, returned_at = NULL, updated_at = NOW() WHERE id = ${id}`;
          p = await readOne(sql, id);
          await logAudit(sql, req, { action: 'gate_pass.return_undo', entityType: 'gate_pass', entityId: id, summary: `Gate Pass: ${passNo(id)} is pending again (Returned undone)` });
        }
      } else {
        if (!was.returns.length && was.returned_on) return res.status(400).json({ error: 'This gate pass is already returned.' });
        const on = isoDate(b.returned_on);
        if (!on) return res.status(400).json({ error: 'Pick the date it came back.' });
        if (on < was.pass_date) return res.status(400).json({ error: 'It cannot come back before the day it went out.' });
        const note = txt(b.note, 500);
        const lines = [];
        for (const l of (Array.isArray(b.lines) ? b.lines : [])) {
          const i = parseInt(l && l.i, 10), it = was.items[i];
          if (!it) continue;
          const q = num(l.qty);
          if (isNaN(q) || q < 0) return res.status(400).json({ error: `Line ${i + 1}: write how many came back as a number.` });
          if (!q) continue;
          if (typeof it.qty === 'number' && r3(was.back[i] + q) > it.qty + 1e-9) return res.status(400).json({ error: `Line ${i + 1} (${it.desc}): only ${r3(it.qty - was.back[i])} ${it.unit || ''} is still out.`.replace(/ +\./, '.') });
          lines.push({ i, qty: r3(q) });
        }
        if (!lines.length) return res.status(400).json({ error: 'Write how much came back on at least one line.' });
        const entry = { on, note, lines, by: actor(req), at: new Date().toISOString() };
        await sql`UPDATE gate_passes SET returns = ${JSON.stringify([...was.returns, entry])}::jsonb, updated_at = NOW() WHERE id = ${id}`;
        p = await syncReturned(sql, id);
        const what = lines.map(l => `${l.qty}${was.items[l.i].unit ? ' ' + was.items[l.i].unit : ''} ${was.items[l.i].desc}`).join(', ');
        await logAudit(sql, req, { action: 'gate_pass.return', entityType: 'gate_pass', entityId: id, summary: `Gate Pass: ${passNo(id)} - back on ${on}: ${what}${p.returned_on ? ' (all back)' : ' (part)'}${note ? ' - ' + note : ''}` });
      }
      res.json(p);
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  // Photos: { data: 'data:image/jpeg;base64,...' } (shrunk on the page), at most 4 a pass.
  app.post('/api/gate-passes/:id(\\d+)/photos', requireAuth, async (req, res) => {
    try {
      if (!canMake(req.user)) return res.status(403).json({ error: 'Not allowed - Gate Pass access required' });
      await ensureSchema();
      const sql = getDb();
      const id = parseInt(req.params.id, 10) || 0;
      const [p] = await sql`SELECT id FROM gate_passes WHERE id = ${id} AND deleted_at IS NULL`;
      if (!p) return res.status(404).json({ error: 'That gate pass is gone - refresh.' });
      const data = String((req.body && req.body.data) || '');
      const m = data.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
      if (!m) return res.status(400).json({ error: 'That is not a photo.' });
      if (Buffer.byteLength(m[1], 'base64') > MAX_PHOTO_BYTES) return res.status(400).json({ error: 'That photo is too big.' });
      const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM gate_pass_photos WHERE pass_id = ${id} AND deleted_at IS NULL`;
      if (n >= MAX_PHOTOS) return res.status(400).json({ error: `A gate pass takes up to ${MAX_PHOTOS} photos.` });
      const [ph] = await sql`INSERT INTO gate_pass_photos (pass_id, data, by_name) VALUES (${id}, ${m[1]}, ${actor(req)}) RETURNING id`;
      await logAudit(sql, req, { action: 'gate_pass.photo_add', entityType: 'gate_pass', entityId: id, summary: `Gate Pass: ${passNo(id)} - photo added` });
      res.json({ id: ph.id });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });
  app.get('/api/gate-passes/:id(\\d+)/photos/:pid(\\d+)', requireAuth, async (req, res) => {
    try {
      if (!canSee(req.user)) return res.status(403).json({ error: 'Not allowed - Gate Pass Register access required' });
      await ensureSchema();
      const [ph] = await getDb()`SELECT data FROM gate_pass_photos WHERE id = ${parseInt(req.params.pid, 10) || 0} AND pass_id = ${parseInt(req.params.id, 10) || 0} AND deleted_at IS NULL`;
      if (!ph) return res.status(404).json({ error: 'That photo is not there.' });
      res.set('Cache-Control', 'private, max-age=86400');
      res.type('image/jpeg').send(Buffer.from(ph.data, 'base64'));
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });
  app.delete('/api/gate-passes/:id(\\d+)/photos/:pid(\\d+)', requireAuth, async (req, res) => {
    try {
      if (!canMake(req.user)) return res.status(403).json({ error: 'Not allowed - Gate Pass access required' });
      await ensureSchema();
      const sql = getDb();
      const id = parseInt(req.params.id, 10) || 0;
      const r = await sql`UPDATE gate_pass_photos SET deleted_at = NOW() WHERE id = ${parseInt(req.params.pid, 10) || 0} AND pass_id = ${id} AND deleted_at IS NULL RETURNING id`;
      if (!r.length) return res.status(404).json({ error: 'That photo is gone - refresh.' });
      await logAudit(sql, req, { action: 'gate_pass.photo_remove', entityType: 'gate_pass', entityId: id, summary: `Gate Pass: ${passNo(id)} - photo removed` });
      res.json({ ok: true });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.delete('/api/gate-passes/:id(\\d+)', requireAuth, async (req, res) => {
    try {
      if (!isSA(req.user)) return res.status(403).json({ error: 'Only the Super Admin can delete a gate pass.' });
      await ensureSchema();
      const sql = getDb();
      const id = parseInt(req.params.id, 10) || 0;
      const [p] = await sql`UPDATE gate_passes SET deleted_at = NOW(), deleted_by = ${actor(req)} WHERE id = ${id} AND deleted_at IS NULL RETURNING *`;
      if (!p) return res.status(404).json({ error: 'That gate pass is gone - refresh.' });
      await logAudit(sql, req, { action: 'gate_pass.delete', entityType: 'gate_pass', entityId: id, summary: `Gate Pass: deleted ${say(p)} - its number is not used again` });
      res.json({ ok: true });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });
};
