// ── PO Register (owner, 2026-12-14) ──────────────────────────────────────────────────────────────────────────────
// The PM writes each order line as it comes in: the company, the product (job name), the P.O. No., the PO qty and
// the delivery date. "Make Job Card" opens a new job card for it, filled like Duplicate (from the product's latest
// job card) with the PO No., PO qty and delivery date already in; the PO line keeps that job card's number (job_ids),
// so the line follows the job: blue when its job card is made, yellow partly delivered, green delivered. A job card
// made the usual way with the same company, product and P.O. No. belongs to the line too (the page matches it).
// One PO line may need several job cards (a split), and many lines share one P.O. No.
//
// A job card made without a PO line shows in the register by itself (the page works it out from the job - nothing is
// written for it); one with no P.O. No. is under the "No PO number" filter, and the number the PM types there goes
// onto the job card. Jobs delivered before the register started are not shown (po_register_from).
//
// Who may do what (Access Register, PO Register tab):
//   po_register_tab_access - see the tab
//   po_register_edit       - add / edit / remove PO lines, make their job cards, write a job's P.O. No., rename a tab
'use strict';

module.exports = function registerPoRegisterRoutes(app, deps) {
  const { getDb, dbReady, logAudit, userHasBtn, userHasRole, requireAuth } = deps;

  const isSA = u => userHasRole(u, 'super_admin');
  // The PM Register is in this tab now (owner, 2026-12-22): its report access opens it too.
  const canSee = u => isSA(u) || userHasBtn(u, 'po_register_tab_access', 'view') || userHasBtn(u, 'rpt_pm_checked', 'view');
  const canEdit = u => isSA(u) || userHasBtn(u, 'po_register_edit');
  const actor = req => String((req.user && req.user.name) || (req.user && req.user.email) || 'Someone');
  const txt = (v, max = 200) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const isoDate = v => { const s = String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) ? s : ''; };

  let schemaReady = null;
  function ensureSchema() {
    if (!schemaReady) schemaReady = (async () => {
      await dbReady;
      const sql = getDb();
      await sql`CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT)`;
      await sql`
        CREATE TABLE IF NOT EXISTS po_entries (
          id            SERIAL PRIMARY KEY,
          company       TEXT NOT NULL DEFAULT '',
          product       TEXT NOT NULL DEFAULT '',
          po_no         TEXT NOT NULL DEFAULT '',
          po_qty        TEXT NOT NULL DEFAULT '',
          delivery_date TEXT,
          notes         TEXT NOT NULL DEFAULT '',
          job_ids       JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_by    TEXT,
          created_at    TIMESTAMPTZ DEFAULT NOW(),
          updated_at    TIMESTAMPTZ DEFAULT NOW(),
          deleted_at    TIMESTAMPTZ,
          deleted_by    TEXT
        )`;
      await sql`CREATE INDEX IF NOT EXISTS po_entries_live_idx ON po_entries (company) WHERE deleted_at IS NULL`;
      await sql`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS po_due_date TEXT`;
      // The PO's own date (owner, 2026-12-22): today when the PM adds it, or the day it came. A line written before
      // this has none - the day it was written stands for it.
      await sql`ALTER TABLE po_entries ADD COLUMN IF NOT EXISTS po_date TEXT`;
      await sql`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS po_date TEXT`;
      // From when the register runs: a job delivered before this is not in it (set once, the first time).
      await sql`INSERT INTO schema_meta (key, value) VALUES ('po_register_from', ${new Date().toISOString()}) ON CONFLICT (key) DO NOTHING`;
    })().catch(e => { schemaReady = null; throw e; });
    return schemaReady;
  }
  const shortNames = async (sql) => {
    const [r] = await sql`SELECT value FROM schema_meta WHERE key = 'po_company_short'`;
    try { const o = JSON.parse((r && r.value) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
  };
  const fields = (b) => ({
    company: txt(b.company), product: txt(b.product), po_no: txt(b.po_no, 80),
    po_qty: txt(b.po_qty, 40), delivery_date: isoDate(b.delivery_date) || null, notes: txt(b.notes, 500),
    po_date: isoDate(b.po_date) || null,
  });
  // The PO line's dates on its job card (owner, 2026-12-22): the client's delivery date as the "Due date" (green, under
  // the job's own Deadline - the date we planned) and the PO date (blue, under the job card's Date). A job belongs to
  // a line by "Make Job Card", or - made the usual way - by the same company, product and P.O. No. (as the page matches
  // it). Only jobs whose dates really change are written, so the jobs' changed-only refresh carries them to every screen.
  async function syncPoDue(sql, jobId) {
    const one = jobId ? parseInt(jobId, 10) || null : null;
    await sql`
      UPDATE jobs j SET po_due_date = m.d, po_date = m.pd
      FROM (
        SELECT j2.id, x.delivery_date AS d, x.pd
        FROM jobs j2 LEFT JOIN LATERAL (
          SELECT e.delivery_date, COALESCE(e.po_date, to_char(e.created_at AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD')) AS pd
          FROM po_entries e
          WHERE e.deleted_at IS NULL
            AND (e.job_ids @> to_jsonb(j2.id)
                 OR (btrim(e.po_no) <> ''
                     AND lower(regexp_replace(btrim(e.po_no), '\\s+', ' ', 'g')) = lower(regexp_replace(btrim(COALESCE(j2.ref, '')), '\\s+', ' ', 'g'))
                     AND lower(regexp_replace(btrim(e.company), '\\s+', ' ', 'g')) = lower(regexp_replace(btrim(COALESCE(j2.client, '')), '\\s+', ' ', 'g'))
                     AND lower(regexp_replace(btrim(e.product), '\\s+', ' ', 'g')) = lower(regexp_replace(btrim(COALESCE(j2.name, '')), '\\s+', ' ', 'g'))))
          ORDER BY (e.job_ids @> to_jsonb(j2.id)) DESC, e.id DESC LIMIT 1) x ON true
        WHERE j2.deleted_at IS NULL AND (${one}::int IS NULL OR j2.id = ${one}::int)
          AND (btrim(COALESCE(j2.ref, '')) <> '' OR j2.po_due_date IS NOT NULL OR j2.po_date IS NOT NULL
            OR EXISTS (SELECT 1 FROM po_entries e2 WHERE e2.deleted_at IS NULL AND e2.job_ids @> to_jsonb(j2.id)))
      ) m
      WHERE j.id = m.id AND (COALESCE(j.po_due_date, '') <> COALESCE(m.d, '') OR COALESCE(j.po_date, '') <> COALESCE(m.pd, ''))`;
  }
  // The job card routes (server.js) call it for the one job they saved.
  if (app.locals) app.locals.syncPoDue = async (sql, jobId) => { await ensureSchema(); return syncPoDue(sql, jobId); };
  const say = e =>`PO ${e.po_no || '(no number)'}${e.po_date ? ' of ' + e.po_date : ''} · ${e.product} · ${e.company}${e.po_qty ? ' · qty ' + e.po_qty : ''}${e.delivery_date ? ' · delivery ' + e.delivery_date : ''}`;

  app.get('/api/po-register', requireAuth, async (req, res) => {
    try {
      if (!canSee(req.user)) return res.status(403).json({ error: 'Not allowed - PO Register access required' });
      await ensureSchema();
      const sql = getDb();
      // Job cards made since the last look (the usual way, same company / product / P.O. No.) get their PO date.
      try { await syncPoDue(sql); } catch (e) { console.error('po due sync:', e.message); }
      const entries = await sql`SELECT * FROM po_entries WHERE deleted_at IS NULL ORDER BY id`;
      const [f] = await sql`SELECT value FROM schema_meta WHERE key = 'po_register_from'`;
      res.json({ entries, from: (f && f.value) || null, short_names: await shortNames(sql), can_edit: canEdit(req.user) });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.post('/api/po-register', requireAuth, async (req, res) => {
    try {
      if (!canEdit(req.user)) return res.status(403).json({ error: 'Not allowed - PO Register edit access required' });
      await ensureSchema();
      const sql = getDb();
      const f = fields(req.body || {});
      if (!f.company || !f.product) return res.status(400).json({ error: 'Pick the company and the product.' });
      const [e] = await sql`INSERT INTO po_entries (company, product, po_no, po_qty, delivery_date, notes, created_by, po_date)
        VALUES (${f.company}, ${f.product}, ${f.po_no}, ${f.po_qty}, ${f.delivery_date}, ${f.notes}, ${actor(req)},
          COALESCE(${f.po_date}, to_char(NOW() AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD'))) RETURNING *`;
      await logAudit(sql, req, { action: 'po.create', entityType: 'po_entry', entityId: e.id, summary: `PO Register: added ${say(e)}` });
      try { await syncPoDue(sql); } catch (er) { console.error('po due sync:', er.message); }
      res.json(e);
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.put('/api/po-register/:id', requireAuth, async (req, res) => {
    try {
      if (!canEdit(req.user)) return res.status(403).json({ error: 'Not allowed - PO Register edit access required' });
      await ensureSchema();
      const sql = getDb();
      const id = parseInt(req.params.id, 10);
      const [was] = await sql`SELECT * FROM po_entries WHERE id = ${id} AND deleted_at IS NULL`;
      if (!was) return res.status(404).json({ error: 'That PO line is gone - refresh.' });
      const f = fields({ ...was, ...(req.body || {}) });
      if (!f.company || !f.product) return res.status(400).json({ error: 'Pick the company and the product.' });
      const [e] = await sql`UPDATE po_entries SET company = ${f.company}, product = ${f.product}, po_no = ${f.po_no}, po_qty = ${f.po_qty},
          delivery_date = ${f.delivery_date}, notes = ${f.notes}, po_date = COALESCE(${f.po_date}, po_date), updated_at = NOW() WHERE id = ${id} RETURNING *`;
      // A new P.O. No. goes onto its job cards too (one that still had the old number, or none).
      let jobs = [];
      if (f.po_no !== was.po_no) {
        jobs = await sql`UPDATE jobs SET ref = ${f.po_no}
          WHERE deleted_at IS NULL AND id IN (SELECT (x #>> '{}')::int FROM jsonb_array_elements(COALESCE(${JSON.stringify(was.job_ids || [])}::jsonb, '[]'::jsonb)) x)
            AND COALESCE(ref, '') IN (${was.po_no || ''}, '')
          RETURNING id, ref`;
      }
      await logAudit(sql, req, { action: 'po.update', entityType: 'po_entry', entityId: id, summary: `PO Register: ${say(was)} → ${say(e)}${jobs.length ? ` (P.O. No. on ${jobs.map(j => 'E-' + j.id).join(', ')} too)` : ''}` });
      try { await syncPoDue(sql); } catch (er) { console.error('po due sync:', er.message); }
      res.json({ entry: e, jobs });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.delete('/api/po-register/:id', requireAuth, async (req, res) => {
    try {
      if (!canEdit(req.user)) return res.status(403).json({ error: 'Not allowed - PO Register edit access required' });
      await ensureSchema();
      const sql = getDb();
      const id = parseInt(req.params.id, 10);
      const [e] = await sql`UPDATE po_entries SET deleted_at = NOW(), deleted_by = ${actor(req)} WHERE id = ${id} AND deleted_at IS NULL RETURNING *`;
      if (!e) return res.status(404).json({ error: 'That PO line is gone - refresh.' });
      await logAudit(sql, req, { action: 'po.delete', entityType: 'po_entry', entityId: id, summary: `PO Register: removed ${say(e)}` });
      try { await syncPoDue(sql); } catch (er) { console.error('po due sync:', er.message); }
      res.json({ ok: true });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  // "Make Job Card": the new job card is this PO line's.
  app.post('/api/po-register/:id/link', requireAuth, async (req, res) => {
    try {
      if (!canEdit(req.user)) return res.status(403).json({ error: 'Not allowed - PO Register edit access required' });
      await ensureSchema();
      const sql = getDb();
      const id = parseInt(req.params.id, 10);
      const jobId = parseInt(req.body && req.body.job_id, 10);
      if (!Number.isFinite(jobId)) return res.status(400).json({ error: 'Which job?' });
      // One PO line has one job card (owner, 2026-12-22 - no more splits).
      const [has] = await sql`SELECT j.id FROM po_entries e JOIN jobs j ON e.job_ids @> to_jsonb(j.id)
        WHERE e.id = ${id} AND e.deleted_at IS NULL AND j.deleted_at IS NULL AND j.id <> ${jobId} LIMIT 1`;
      if (has) return res.status(409).json({ error: `This PO line already has its job card (E-${has.id}). One PO line has one job card.` });
      const [e] = await sql`UPDATE po_entries SET job_ids = CASE WHEN job_ids @> ${JSON.stringify([jobId])}::jsonb THEN job_ids
            ELSE job_ids || ${JSON.stringify([jobId])}::jsonb END, updated_at = NOW()
          WHERE id = ${id} AND deleted_at IS NULL RETURNING *`;
      if (!e) return res.status(404).json({ error: 'That PO line is gone - refresh.' });
      await logAudit(sql, req, { action: 'po.link', entityType: 'po_entry', entityId: id, summary: `PO Register: job card E-${jobId} made for ${say(e)}` });
      try { await syncPoDue(sql); } catch (er) { console.error('po due sync:', er.message); }
      res.json(e);
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  // A job card with no P.O. No.: the PM writes it here and it goes onto the job card.
  app.post('/api/po-register/job/:jobId/po-no', requireAuth, async (req, res) => {
    try {
      if (!canEdit(req.user)) return res.status(403).json({ error: 'Not allowed - PO Register edit access required' });
      await ensureSchema();
      const sql = getDb();
      const jobId = parseInt(req.params.jobId, 10);
      const poNo = txt(req.body && req.body.po_no, 80);
      if (!poNo) return res.status(400).json({ error: 'Write the P.O. No.' });
      const [was] = await sql`SELECT id, ref FROM jobs WHERE id = ${jobId} AND deleted_at IS NULL`;
      if (!was) return res.status(404).json({ error: 'Job not found' });
      const [j] = await sql`UPDATE jobs SET ref = ${poNo} WHERE id = ${jobId} RETURNING id, ref`;
      await logAudit(sql, req, { action: 'job.update', entityType: 'job', entityId: jobId,
        summary: `P.O. No. ${was.ref ? `changed from ${was.ref} to` : 'set to'} ${poNo} (from the PO Register)` });
      res.json(j);
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  // A company tab's short name (the app shortens it by itself; the PM may set it once).
  app.put('/api/po-register/short-name', requireAuth, async (req, res) => {
    try {
      if (!canEdit(req.user)) return res.status(403).json({ error: 'Not allowed - PO Register edit access required' });
      await ensureSchema();
      const sql = getDb();
      const company = txt(req.body && req.body.company).toLowerCase();
      const short = txt(req.body && req.body.short, 40);
      if (!company) return res.status(400).json({ error: 'Which company?' });
      const map = await shortNames(sql);
      if (short) map[company] = short; else delete map[company];
      await sql`INSERT INTO schema_meta (key, value) VALUES ('po_company_short', ${JSON.stringify(map)})
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      res.json({ short_names: map });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });
};
