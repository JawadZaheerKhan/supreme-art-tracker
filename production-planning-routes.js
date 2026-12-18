// ── Production Planning (owner, 2026-12-16) ───────────────────────────────────────────────────────────────────────
// The Production Planning form (PRD/QR/009-1) in the app, set out like Design Tasks. The PM puts jobs on the plan by
// their job number (the P.O. No. comes from the job), writes the Required Date and the To Be Printed Date, and ticks
// the job's requirements as they arrive: Shade Card, Board, Plates, Die, Coating Material, each with its date. The
// page ticks Board by itself when the paper is in the store or issued, and Plates for an old (repeat) job or when CTP
// is done. The Line Manager signs a row. A row turns green when the job is printed; a job printed after its Required
// Date is marked late, and printed after its To Be Printed Date the print date goes into Revised Print Date. A row the
// PM takes off the plan is gone - there is no history (owner: "no history is needed for that").
//
// Who may do what (Access Register, Production Planning tab):
//   prod_plan_tab_access - see the tab and print the form
//   prod_plan_edit       - PM: add / remove jobs, dates, ticks, remarks, the order
//   prod_plan_lm_sign    - the Line Manager's sign on a row
'use strict';

module.exports = function registerProductionPlanningRoutes(app, deps) {
  const { getDb, dbReady, logAudit, userHasBtn, userHasRole, requireAuth, businessDateISO } = deps;

  const REQS = ['shade', 'board', 'plates', 'die', 'coating'];
  const REQ_LABEL = { shade: 'Shade Card', board: 'Board', plates: 'Plates', die: 'Die', coating: 'Coating Material' };

  const isSA = u => userHasRole(u, 'super_admin');
  const canSee = u => isSA(u) || userHasBtn(u, 'prod_plan_tab_access', 'view');
  const canEdit = u => isSA(u) || userHasBtn(u, 'prod_plan_edit');
  const canSign = u => isSA(u) || userHasBtn(u, 'prod_plan_lm_sign');
  const actor = req => String((req.user && req.user.name) || (req.user && req.user.email) || 'Someone');
  const txt = (v, max = 200) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const isoDate = v => { const s = String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) ? s : ''; };

  let schemaReady = null;
  function ensureSchema() {
    if (!schemaReady) schemaReady = (async () => {
      await dbReady;
      const sql = getDb();
      await sql`
        CREATE TABLE IF NOT EXISTS production_plan (
          id            SERIAL PRIMARY KEY,
          job_id        INTEGER,
          job_no        TEXT NOT NULL DEFAULT '',
          job_name      TEXT NOT NULL DEFAULT '',
          company       TEXT NOT NULL DEFAULT '',
          po_no         TEXT NOT NULL DEFAULT '',
          required_date TEXT,
          to_print_date TEXT,
          revised_date  TEXT,
          reqs          JSONB NOT NULL DEFAULT '{}'::jsonb,
          board_seen    TEXT,
          lm_name       TEXT,
          lm_at         TIMESTAMPTZ,
          remarks       TEXT NOT NULL DEFAULT '',
          sort_order    INTEGER,
          created_by    TEXT,
          created_at    TIMESTAMPTZ DEFAULT NOW(),
          updated_at    TIMESTAMPTZ DEFAULT NOW()
        )`;
      await sql`CREATE INDEX IF NOT EXISTS production_plan_job_idx ON production_plan (job_id)`;
    })().catch(e => { schemaReady = null; throw e; });
    return schemaReady;
  }
  async function db() { await ensureSchema(); return getDb(); }

  const fail = (res, err) => { console.error('production-plan:', err); res.status(500).json({ error: err.message || 'Failed' }); };
  function gate(check) {
    return (req, res, next) => requireAuth(req, res, () => {
      if (!check(req.user)) return res.status(403).json({ error: 'Not allowed' });
      next();
    });
  }
  // What the page needs of each job: the P.O. No. and name live from the job, and what the auto ticks read.
  async function jobsOf(sql, ids) {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return new Map();
    const rows = await sql`SELECT id, name, client, ref, qty, job_type, issuance_status, issued_at, stage_index, stages, deleted_at
                           FROM jobs WHERE id = ANY(${list})`;
    return new Map(rows.map(j => [j.id, j]));
  }
  async function shape(sql, rows) {
    const jm = await jobsOf(sql, rows.map(r => r.job_id));
    return rows.map(r => ({ ...r, job: r.job_id && jm.has(r.job_id) ? jm.get(r.job_id) : null }));
  }
  async function getRow(sql, id) {
    const [r] = await sql`SELECT * FROM production_plan WHERE id = ${id}`;
    return r || null;
  }
  const label = r => [r.job_no, r.job_name].filter(Boolean).join(' · ') || ('Row #' + r.id);

  app.get('/api/production-plan', gate(canSee), async (req, res) => {
    try {
      const sql = await db();
      const rows = await sql`SELECT * FROM production_plan ORDER BY sort_order ASC NULLS LAST, id ASC`;
      res.json({ rows: await shape(sql, rows), today: businessDateISO(),
        can: { edit: canEdit(req.user), sign: canSign(req.user) }, me: actor(req) });
    } catch (err) { fail(res, err); }
  });

  // A job onto the plan: by its number - the P.O. No., name and company come from the job.
  app.post('/api/production-plan', gate(canEdit), async (req, res) => {
    try {
      const sql = await db();
      const b = req.body || {};
      const jobId = parseInt(b.job_id, 10) || null;
      let job = null;
      if (jobId) {
        [job] = await sql`SELECT id, name, client, ref FROM jobs WHERE id = ${jobId} AND deleted_at IS NULL`;
        if (!job) return res.status(400).json({ error: `Job E-${jobId} is not in the app.` });
        const [dup] = await sql`SELECT id FROM production_plan WHERE job_id = ${jobId}`;
        if (dup) return res.status(400).json({ error: `Job E-${jobId} is on the plan already.` });
      }
      const jobNo = job ? 'E-' + job.id : txt(b.job_no, 40);
      if (!jobNo) return res.status(400).json({ error: 'Type the job number.' });
      // The ticks (with the Required / Done dates) the PM set in the green row, saved as the row goes on the plan.
      const reqs = {};
      if (b.reqs && typeof b.reqs === 'object') {
        for (const k of REQS) {
          const m = b.reqs[k];
          if (!m) continue;
          const required = isoDate(m.required) || '';
          const done = isoDate(m.done) || (m.on ? businessDateISO() : '');
          if (m.on) reqs[k] = { on: true, required, done, by: actor(req), at: new Date().toISOString() };
          else if (required) reqs[k] = { on: false, required, done: '', by: actor(req), at: new Date().toISOString() };
        }
      }
      const [{ n }] = await sql`SELECT COALESCE(MAX(sort_order), 0)::int + 1 AS n FROM production_plan`;
      const [row] = await sql`
        INSERT INTO production_plan (job_id, job_no, job_name, company, po_no, required_date, to_print_date, remarks, reqs, sort_order, created_by)
        VALUES (${job ? job.id : null}, ${jobNo}, ${job ? job.name || '' : txt(b.job_name)}, ${job ? job.client || '' : txt(b.company, 120)},
                ${job ? job.ref || '' : txt(b.po_no, 60)}, ${isoDate(b.required_date) || null}, ${isoDate(b.to_print_date) || null},
                ${txt(b.remarks, 500)}, ${JSON.stringify(reqs)}::jsonb, ${n}, ${actor(req)})
        RETURNING *`;
      await logAudit(sql, req, { action: 'prod_plan.add', entityType: 'job', entityId: row.job_id, summary: `Production Planning: ${label(row)} put on the plan` });
      res.json((await shape(sql, [row]))[0]);
    } catch (err) { fail(res, err); }
  });

  // The PM's changes: the dates, the remarks, a requirement ticked / unticked (with its date).
  app.put('/api/production-plan/:id', gate(canEdit), async (req, res) => {
    try {
      const sql = await db();
      const id = parseInt(req.params.id, 10);
      const r = await getRow(sql, id);
      if (!r) return res.status(404).json({ error: 'Not on the plan any more - refresh.' });
      const b = req.body || {};
      const next = { ...r };
      const changes = [];
      for (const k of ['required_date', 'to_print_date', 'revised_date']) {
        if (b[k] === undefined) continue;
        const v = isoDate(b[k]) || null;
        if (v !== (r[k] || null)) { next[k] = v; changes.push(`${k.replace(/_/g, ' ')} ${v || '—'}`); }
      }
      if (b.remarks !== undefined) { const v = txt(b.remarks, 500); if (v !== (r.remarks || '')) { next.remarks = v; changes.push('remarks'); } }
      if (b.po_no !== undefined && !r.job_id) { next.po_no = txt(b.po_no, 60); changes.push('P.O. No.'); }
      const reqs = (r.reqs && typeof r.reqs === 'object') ? { ...r.reqs } : {};
      if (b.req && REQS.includes(b.req.key)) {
        const k = b.req.key;
        const cur = reqs[k] && typeof reqs[k] === 'object' ? reqs[k] : {};
        // Old shape may have { date }: carry it as "done" so nothing is lost.
        const curDone = cur.done || cur.date || '';
        const curReq = cur.required || '';
        const nextOn = b.req.on === undefined ? !!cur.on : !!b.req.on;
        const nextRequired = b.req.required !== undefined ? (isoDate(b.req.required) || '') : curReq;
        const nextDone = b.req.done !== undefined ? (isoDate(b.req.done) || '') : (nextOn ? (curDone || businessDateISO()) : '');
        if (!nextOn && !nextRequired) {
          // No tick and no required date: drop the entry so the auto (board / plates) can show again.
          if (reqs[k]) { delete reqs[k]; changes.push(`${REQ_LABEL[k]} cleared`); }
        } else {
          reqs[k] = { on: nextOn, required: nextRequired, done: nextOn ? nextDone : '', by: actor(req), at: new Date().toISOString() };
          const bits = [nextOn ? '✓' : 'untick'];
          if (nextRequired) bits.push('req ' + nextRequired);
          if (nextOn && reqs[k].done) bits.push('done ' + reqs[k].done);
          changes.push(`${REQ_LABEL[k]} ${bits.join(' / ')}`);
        }
      }
      if (!changes.length) return res.json((await shape(sql, [r]))[0]);
      const [row] = await sql`
        UPDATE production_plan SET required_date = ${next.required_date || null}, to_print_date = ${next.to_print_date || null},
               revised_date = ${next.revised_date || null}, remarks = ${next.remarks || ''}, po_no = ${next.po_no || ''},
               reqs = ${JSON.stringify(reqs)}::jsonb, updated_at = NOW()
         WHERE id = ${id} RETURNING *`;
      await logAudit(sql, req, { action: 'prod_plan.edit', entityType: 'job', entityId: row.job_id, summary: `Production Planning: ${label(row)} - ${changes.join('; ')}` });
      res.json((await shape(sql, [row]))[0]);
    } catch (err) { fail(res, err); }
  });

  // The first day the page found the job's board in the store - kept, so its Board tick shows that date.
  app.post('/api/production-plan/:id/board-seen', gate(canSee), async (req, res) => {
    try {
      const sql = await db();
      const id = parseInt(req.params.id, 10);
      const [row] = await sql`UPDATE production_plan SET board_seen = ${businessDateISO()} WHERE id = ${id} AND board_seen IS NULL RETURNING *`;
      res.json(row ? (await shape(sql, [row]))[0] : { ok: true });
    } catch (err) { fail(res, err); }
  });

  // The Line Manager's sign: the name (the login's name, or the one typed on a shared login) and the time.
  app.post('/api/production-plan/:id/sign', gate(canSign), async (req, res) => {
    try {
      const sql = await db();
      const id = parseInt(req.params.id, 10);
      const name = txt((req.body && req.body.name) || actor(req), 80);
      const [row] = await sql`UPDATE production_plan SET lm_name = ${name}, lm_at = NOW(), updated_at = NOW() WHERE id = ${id} RETURNING *`;
      if (!row) return res.status(404).json({ error: 'Not on the plan any more - refresh.' });
      await logAudit(sql, req, { action: 'prod_plan.sign', entityType: 'job', entityId: row.job_id, summary: `Production Planning: ${label(row)} signed by the Line Manager (${name})` });
      res.json((await shape(sql, [row]))[0]);
    } catch (err) { fail(res, err); }
  });
  app.delete('/api/production-plan/:id/sign', gate(u => canSign(u) || canEdit(u)), async (req, res) => {
    try {
      const sql = await db();
      const id = parseInt(req.params.id, 10);
      const [row] = await sql`UPDATE production_plan SET lm_name = NULL, lm_at = NULL, updated_at = NOW() WHERE id = ${id} RETURNING *`;
      if (!row) return res.status(404).json({ error: 'Not on the plan any more - refresh.' });
      await logAudit(sql, req, { action: 'prod_plan.unsign', entityType: 'job', entityId: row.job_id, summary: `Production Planning: ${label(row)} - the Line Manager's sign taken off` });
      res.json((await shape(sql, [row]))[0]);
    } catch (err) { fail(res, err); }
  });

  // The PM's order: the top row is the first job to print.
  app.put('/api/production-plan-order', gate(canEdit), async (req, res) => {
    try {
      const sql = await db();
      const ids = (Array.isArray(req.body && req.body.ids) ? req.body.ids : []).map(x => parseInt(x, 10)).filter(Boolean);
      for (let i = 0; i < ids.length; i++) await sql`UPDATE production_plan SET sort_order = ${i + 1} WHERE id = ${ids[i]}`;
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });

  // Off the plan - gone, no history (owner, 2026-12-16). The Activity Log keeps the line.
  app.delete('/api/production-plan/:id', gate(canEdit), async (req, res) => {
    try {
      const sql = await db();
      const id = parseInt(req.params.id, 10);
      const [row] = await sql`DELETE FROM production_plan WHERE id = ${id} RETURNING *`;
      if (!row) return res.status(404).json({ error: 'Not on the plan any more - refresh.' });
      await logAudit(sql, req, { action: 'prod_plan.remove', entityType: 'job', entityId: row.job_id, summary: `Production Planning: ${label(row)} taken off the plan` });
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });
};
