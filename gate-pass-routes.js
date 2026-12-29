// ── Outward Gate Pass (owner, 2026-12-29) ──────────────────────────────────────────────────────────────────────────
// The owner's paper form, kept simple ("i dont want a complex system i want simple"): a Gate Pass button (on the Jobs
// page, like the Dispatch Note) makes a pass - Outward No. OGP-0001, OGP-0002 ... (its own running number), date and
// time, Issued To, Driver / Carrier, Vehicle No., Category, Returnable Yes / No, up to 10 lines (Description, DC No.,
// Qty, Remarks) - and prints it 3 times: Original, Gate Copy, Receiver Copy. Prepared By is the one who made it.
// The Gate Pass Register (Reports) lists them; a Returnable pass is Pending until someone marks it Returned (the date
// and a note - the whole pass at once). Nothing here touches stock or jobs.
// Later the ERP may make passes through this too (one register, one format - owner, 2026-12-29); not built yet.
//
// Who may do what (Access Register):
//   job_btn_gate_pass        - Jobs: the Gate Pass button - make a pass, edit one, print it again
//   rpt_gate_pass_register   - Reports: the Gate Pass Register (see and print)
//   gate_pass_btn_return     - the register's Mark Returned (and Undo)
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
    })().catch(e => { schemaReady = null; throw e; });
    return schemaReady;
  }
  const out = r => r && ({ ...r, no: passNo(r.id) });
  // The form's fields, checked. A wrong one -> { error }.
  function fields(b) {
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 10).map(x => ({
      desc: txt(x && x.desc, 300), dc_no: txt(x && x.dc_no, 60), qty: txt(x && x.qty, 40), remarks: txt(x && x.remarks, 200),
    })).filter(x => x.desc || x.dc_no || x.qty || x.remarks);
    const f = {
      pass_date: isoDate(b.pass_date), pass_time: hhmm(b.pass_time), issued_to: txt(b.issued_to), driver: txt(b.driver, 100),
      vehicle: txt(b.vehicle, 60), category: CATEGORIES.includes(b.category) ? b.category : '', category_other: txt(b.category_other, 100),
      returnable: b.returnable === true, expected_back: isoDate(b.expected_back) || null, items,
    };
    if (!f.pass_date) return { error: 'Pick the date.' };
    if (!f.issued_to) return { error: 'Write who it is issued to (the receiver / client).' };
    if (!f.category) return { error: 'Pick the category.' };
    if (!items.length) return { error: 'Write at least one item going out.' };
    if (items.some(x => !x.desc)) return { error: 'Every line needs its Description of goods.' };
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
      const rows = await getDb()`SELECT * FROM gate_passes WHERE deleted_at IS NULL ORDER BY id DESC`;
      res.json({ rows: rows.map(out), categories: CATEGORIES });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.get('/api/gate-passes/:id', requireAuth, async (req, res) => {
    try {
      if (!canSee(req.user)) return res.status(403).json({ error: 'Not allowed - Gate Pass Register access required' });
      await ensureSchema();
      const [p] = await getDb()`SELECT * FROM gate_passes WHERE id = ${parseInt(req.params.id, 10) || 0} AND deleted_at IS NULL`;
      if (!p) return res.status(404).json({ error: 'That gate pass is not there.' });
      res.json(out(p));
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.post('/api/gate-passes', requireAuth, async (req, res) => {
    try {
      if (!canMake(req.user)) return res.status(403).json({ error: 'Not allowed - Gate Pass access required' });
      await ensureSchema();
      const f = fields(req.body || {});
      if (f.error) return res.status(400).json({ error: f.error });
      const sql = getDb();
      const [p] = await sql`INSERT INTO gate_passes (pass_date, pass_time, issued_to, driver, vehicle, category, category_other, returnable, expected_back, items, prepared_by)
        VALUES (${f.pass_date}, ${f.pass_time}, ${f.issued_to}, ${f.driver}, ${f.vehicle}, ${f.category}, ${f.category_other}, ${f.returnable}, ${f.expected_back},
          ${JSON.stringify(f.items)}::jsonb, ${actor(req)}) RETURNING *`;
      await logAudit(sql, req, { action: 'gate_pass.create', entityType: 'gate_pass', entityId: p.id, summary: `Gate Pass: made ${say(p)}` });
      res.json(out(p));
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.put('/api/gate-passes/:id', requireAuth, async (req, res) => {
    try {
      if (!canMake(req.user)) return res.status(403).json({ error: 'Not allowed - Gate Pass access required' });
      await ensureSchema();
      const sql = getDb();
      const id = parseInt(req.params.id, 10) || 0;
      const [was] = await sql`SELECT * FROM gate_passes WHERE id = ${id} AND deleted_at IS NULL`;
      if (!was) return res.status(404).json({ error: 'That gate pass is gone - refresh.' });
      const f = fields(req.body || {});
      if (f.error) return res.status(400).json({ error: f.error });
      // Made not returnable: it is not waiting for anything any more.
      const [p] = await sql`UPDATE gate_passes SET pass_date = ${f.pass_date}, pass_time = ${f.pass_time}, issued_to = ${f.issued_to}, driver = ${f.driver},
          vehicle = ${f.vehicle}, category = ${f.category}, category_other = ${f.category_other}, returnable = ${f.returnable}, expected_back = ${f.expected_back},
          items = ${JSON.stringify(f.items)}::jsonb, updated_at = NOW(),
          returned_on = CASE WHEN ${f.returnable} THEN returned_on ELSE NULL END,
          returned_note = CASE WHEN ${f.returnable} THEN returned_note ELSE '' END,
          returned_by = CASE WHEN ${f.returnable} THEN returned_by ELSE NULL END,
          returned_at = CASE WHEN ${f.returnable} THEN returned_at ELSE NULL END
        WHERE id = ${id} RETURNING *`;
      await logAudit(sql, req, { action: 'gate_pass.update', entityType: 'gate_pass', entityId: id, summary: `Gate Pass: edited ${say(was)} → ${say(p)}` });
      res.json(out(p));
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  // Mark Returned: { returned_on, note }. { undo: true } makes it Pending again.
  app.post('/api/gate-passes/:id/return', requireAuth, async (req, res) => {
    try {
      if (!canReturn(req.user)) return res.status(403).json({ error: 'Not allowed - Mark Returned access required' });
      await ensureSchema();
      const sql = getDb();
      const id = parseInt(req.params.id, 10) || 0;
      const b = req.body || {};
      const [was] = await sql`SELECT * FROM gate_passes WHERE id = ${id} AND deleted_at IS NULL`;
      if (!was) return res.status(404).json({ error: 'That gate pass is gone - refresh.' });
      if (!was.returnable) return res.status(400).json({ error: 'This gate pass is not returnable.' });
      let p;
      if (b.undo === true) {
        [p] = await sql`UPDATE gate_passes SET returned_on = NULL, returned_note = '', returned_by = NULL, returned_at = NULL, updated_at = NOW() WHERE id = ${id} RETURNING *`;
        await logAudit(sql, req, { action: 'gate_pass.return_undo', entityType: 'gate_pass', entityId: id, summary: `Gate Pass: ${passNo(id)} is pending again (Returned undone)` });
      } else {
        const on = isoDate(b.returned_on);
        if (!on) return res.status(400).json({ error: 'Pick the date it came back.' });
        if (on < was.pass_date) return res.status(400).json({ error: 'It cannot come back before the day it went out.' });
        const note = txt(b.note, 500);
        [p] = await sql`UPDATE gate_passes SET returned_on = ${on}, returned_note = ${note}, returned_by = ${actor(req)}, returned_at = NOW(), updated_at = NOW() WHERE id = ${id} RETURNING *`;
        await logAudit(sql, req, { action: 'gate_pass.return', entityType: 'gate_pass', entityId: id, summary: `Gate Pass: ${passNo(id)} returned on ${on}${note ? ' - ' + note : ''}` });
      }
      res.json(out(p));
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.delete('/api/gate-passes/:id', requireAuth, async (req, res) => {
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
