// ── Design Tasks (owner, 2026-12-13) ───────────────────────────────────────────────────────────────────────────
// The Design Task Assignment form (PRD/DS/001) in the app. The PM gives each designer tasks from the Jobs list; each
// designer has their own to-do list and both can see each other's. A task that is not done stays on the list day after
// day (it "carries over"): the app counts how many days it has been carried and how many days it is past its target.
// Designers can add tasks of their own, change the status, write notes and attach proofs; the PM can send a task back
// for changes with a reason. Every task stays in the history; the Design Tasks tab prints it in the paper form layout.
//
// Who may do what (Access Register, Design Tasks tab):
//   design_tasks_tab_access - see the tab (both designers' lists and the history)
//   design_tasks_assign     - PM: assign, edit, delete any task, send back for changes
//   design_tasks_work       - designer: add own tasks, change status / notes / files on own tasks
'use strict';

module.exports = function registerDesignTaskRoutes(app, deps) {
  const { getDb, dbReady, logAudit, userHasBtn, userHasRole, requireAuth, businessDateISO, webPush } = deps;

  const STATUSES = ['todo', 'in_progress', 'waiting_client', 'changes', 'done'];
  const STATUS_LABEL = { todo: 'To do', in_progress: 'In progress', waiting_client: 'Waiting on client', changes: 'Changes needed', done: 'Done' };
  const ASSIGNED_BY = ['client', 'pm', 'director'];
  const MAX_FILE_BYTES = 3 * 1024 * 1024;   // Vercel caps a request body at 4.5MB; base64 adds a third

  const isSA = u => userHasRole(u, 'super_admin');
  const canSee = u => isSA(u) || userHasBtn(u, 'design_tasks_tab_access', 'view');
  const canAssign = u => isSA(u) || userHasBtn(u, 'design_tasks_assign');
  const canWork = u => isSA(u) || userHasBtn(u, 'design_tasks_work');
  // A designer works on their own tasks; the PM on every task.
  const canEditTask = (u, t) => canAssign(u) || (canWork(u) && t && Number(t.designer_id) === Number(u.id));
  const actor = req => String((req.user && req.user.name) || (req.user && req.user.email) || 'Someone');
  const txt = (v, max = 300) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const longTxt = (v, max = 2000) => String(v == null ? '' : v).trim().slice(0, max);
  const isoDate = v => { const s = String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) ? s : ''; };

  let schemaReady = null;
  function ensureSchema() {
    if (!schemaReady) schemaReady = (async () => {
      await dbReady;
      const sql = getDb();
      await sql`CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT)`;
      const [m] = await sql`SELECT value FROM schema_meta WHERE key = 'design_tasks_schema'`;
      if (m && m.value === 'v1') return;
      await sql`
        CREATE TABLE IF NOT EXISTS design_tasks (
          id             SERIAL PRIMARY KEY,
          job_id         INTEGER,
          job_no         TEXT NOT NULL DEFAULT '',
          job_name       TEXT NOT NULL DEFAULT '',
          company        TEXT NOT NULL DEFAULT '',
          designer_id    INTEGER,
          designer_name  TEXT NOT NULL DEFAULT '',
          assigned_by    TEXT NOT NULL DEFAULT 'pm',
          priority       TEXT NOT NULL DEFAULT 'normal',
          assigned_date  TEXT NOT NULL,
          target_date    TEXT,
          status         TEXT NOT NULL DEFAULT 'todo',
          completed_date TEXT,
          remarks        TEXT NOT NULL DEFAULT '',
          sent_back      INTEGER NOT NULL DEFAULT 0,
          created_by     TEXT,
          created_by_id  INTEGER,
          created_at     TIMESTAMPTZ DEFAULT NOW(),
          updated_at     TIMESTAMPTZ DEFAULT NOW(),
          deleted_at     TIMESTAMPTZ,
          deleted_by     TEXT
        )`;
      await sql`CREATE INDEX IF NOT EXISTS design_tasks_open_idx ON design_tasks (status) WHERE deleted_at IS NULL`;
      await sql`CREATE INDEX IF NOT EXISTS design_tasks_designer_idx ON design_tasks (designer_id, assigned_date)`;
      await sql`
        CREATE TABLE IF NOT EXISTS design_task_notes (
          id         SERIAL PRIMARY KEY,
          task_id    INTEGER NOT NULL,
          kind       TEXT NOT NULL DEFAULT 'note',
          text       TEXT NOT NULL DEFAULT '',
          file_id    INTEGER,
          by_name    TEXT,
          by_id      INTEGER,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )`;
      await sql`CREATE INDEX IF NOT EXISTS design_task_notes_task_idx ON design_task_notes (task_id)`;
      await sql`
        CREATE TABLE IF NOT EXISTS design_task_files (
          id         SERIAL PRIMARY KEY,
          task_id    INTEGER NOT NULL,
          name       TEXT NOT NULL,
          mime       TEXT NOT NULL,
          size       INTEGER NOT NULL DEFAULT 0,
          data       TEXT NOT NULL,
          by_name    TEXT,
          by_id      INTEGER,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          deleted_at TIMESTAMPTZ
        )`;
      await sql`CREATE INDEX IF NOT EXISTS design_task_files_task_idx ON design_task_files (task_id)`;
      await sql`INSERT INTO schema_meta (key, value) VALUES ('design_tasks_schema', 'v1')
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    })().catch(e => { schemaReady = null; throw e; });
    return schemaReady;
  }
  async function db() { await ensureSchema(); return getDb(); }

  const fail = (res, err) => { console.error('design-tasks:', err); res.status(500).json({ error: err.message || 'Failed' }); };
  function gate(check) {
    return (req, res, next) => requireAuth(req, res, () => {
      if (!check(req.user)) return res.status(403).json({ error: 'Not allowed' });
      next();
    });
  }

  const TASK_COLS = 'id, job_id, job_no, job_name, company, designer_id, designer_name, assigned_by, priority, assigned_date, target_date, status, completed_date, remarks, sent_back, created_by, created_by_id, created_at, updated_at';
  async function taskCounts(sql, ids) {
    if (!ids.length) return { notes: new Map(), files: new Map() };
    const [n, f] = await Promise.all([
      sql`SELECT task_id, COUNT(*)::int AS n FROM design_task_notes WHERE task_id = ANY(${ids}) AND kind = 'note' GROUP BY task_id`,
      sql`SELECT task_id, COUNT(*)::int AS n FROM design_task_files WHERE task_id = ANY(${ids}) AND deleted_at IS NULL GROUP BY task_id`,
    ]);
    return { notes: new Map(n.map(r => [r.task_id, r.n])), files: new Map(f.map(r => [r.task_id, r.n])) };
  }
  async function getTask(sql, id) {
    const [t] = await sql`SELECT * FROM design_tasks WHERE id = ${id} AND deleted_at IS NULL`;
    return t || null;
  }
  async function addNote(sql, req, taskId, kind, text, fileId) {
    await sql`INSERT INTO design_task_notes (task_id, kind, text, file_id, by_name, by_id)
              VALUES (${taskId}, ${kind}, ${text}, ${fileId || null}, ${actor(req)}, ${req.user.id || null})`;
  }
  async function designerOf(sql, id) {
    const [u] = await sql`SELECT id, name, email, role, roles, blocked_at FROM users WHERE id = ${id}`;
    if (!u) return null;
    const roles = Array.isArray(u.roles) && u.roles.length ? u.roles : [u.role];
    return roles.includes('design') ? u : null;
  }
  // A push to the designer's own phones / laptops when the PM gives them a task or sends one back. Best effort.
  async function pushToUser(sql, userId, title, body, tag) {
    try {
      const wp = webPush && webPush();
      if (!wp || !userId) return;
      const subs = await sql`SELECT id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ${userId}`;
      const gone = [];
      await Promise.all(subs.map(async s => {
        try {
          await wp.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title, body, tag }), { TTL: 12 * 3600, urgency: 'normal' });
        } catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) gone.push(s.id); }
      }));
      if (gone.length) await sql`DELETE FROM push_subs WHERE id = ANY(${gone})`;
    } catch (e) { console.error('design-tasks push:', e.message); }
  }
  const jobLabel = t => [t.job_no, t.job_name].filter(Boolean).join(' · ') || ('Task #' + t.id);

  // The designers: every user holding the Design role who is not blocked.
  app.get('/api/design-tasks/designers', gate(canSee), async (req, res) => {
    try {
      const sql = await db();
      const rows = await sql`SELECT id, name, email, picture, role, roles, blocked_at FROM users ORDER BY created_at ASC, id ASC`;
      const list = rows.filter(u => !u.blocked_at && (Array.isArray(u.roles) && u.roles.length ? u.roles : [u.role]).includes('design'))
        .map(u => ({ id: u.id, name: u.name || String(u.email || '').split('@')[0], picture: u.picture || null }));
      res.json({ designers: list, me: req.user.id || null, today: businessDateISO(),
        can: { assign: canAssign(req.user), work: canWork(req.user) } });
    } catch (err) { fail(res, err); }
  });

  // Tasks. Default (the board): every task not done, plus those done since ?since (default: 7 days back).
  // History: ?from=&to= - every task that was on a list in that period (assigned on or before `to`, not finished before
  // `from`). Optional ?designer=.
  app.get('/api/design-tasks', gate(canSee), async (req, res) => {
    try {
      const sql = await db();
      const from = isoDate(req.query.from), to = isoDate(req.query.to);
      const designer = parseInt(req.query.designer, 10) || null;
      let rows;
      if (from || to) {
        const f = from || '0000-01-01', t = to || '9999-12-31';
        rows = await sql`
          SELECT * FROM design_tasks
          WHERE deleted_at IS NULL AND assigned_date <= ${t}
            AND (completed_date IS NULL OR completed_date >= ${f})
            AND (${designer}::int IS NULL OR designer_id = ${designer})
          ORDER BY assigned_date DESC, id DESC
          LIMIT 3000`;
      } else {
        const since = isoDate(req.query.since) || businessDateISO(new Date(Date.now() - 7 * 864e5));
        rows = await sql`
          SELECT * FROM design_tasks
          WHERE deleted_at IS NULL AND (status <> 'done' OR completed_date >= ${since})
            AND (${designer}::int IS NULL OR designer_id = ${designer})
          ORDER BY assigned_date ASC, id ASC
          LIMIT 3000`;
      }
      const c = await taskCounts(sql, rows.map(r => r.id));
      res.json({ today: businessDateISO(), tasks: rows.map(r => {
        const o = {}; for (const k of TASK_COLS.split(', ')) o[k] = r[k];
        o.notes_n = c.notes.get(r.id) || 0; o.files_n = c.files.get(r.id) || 0;
        return o;
      }) });
    } catch (err) { fail(res, err); }
  });

  // One task with its notes / activity and its files (names only; GET .../files/:fid serves the file).
  app.get('/api/design-tasks/:id(\\d+)', gate(canSee), async (req, res) => {
    try {
      const sql = await db();
      const t = await getTask(sql, parseInt(req.params.id, 10));
      if (!t) return res.status(404).json({ error: 'Task not found' });
      const [notes, files] = await Promise.all([
        sql`SELECT id, kind, text, file_id, by_name, by_id, created_at FROM design_task_notes WHERE task_id = ${t.id} ORDER BY created_at ASC, id ASC`,
        sql`SELECT id, name, mime, size, by_name, created_at FROM design_task_files WHERE task_id = ${t.id} AND deleted_at IS NULL ORDER BY id ASC`,
      ]);
      res.json({ task: t, notes, files, can_edit: canEditTask(req.user, t), can_assign: canAssign(req.user) });
    } catch (err) { fail(res, err); }
  });

  function readFields(body, { forAssign }) {
    const b = body || {};
    const out = {
      job_id: parseInt(b.job_id, 10) || null,
      job_no: txt(b.job_no, 40),
      job_name: txt(b.job_name, 200),
      company: txt(b.company, 120),
      assigned_by: ASSIGNED_BY.includes(b.assigned_by) ? b.assigned_by : (forAssign ? 'pm' : 'client'),
      priority: b.priority === 'urgent' ? 'urgent' : 'normal',
      target_date: isoDate(b.target_date) || null,
      remarks: longTxt(b.remarks, 500),
    };
    return out;
  }

  // New task. The PM picks the designer; a designer adds one to their own list.
  app.post('/api/design-tasks', gate(u => canAssign(u) || canWork(u)), async (req, res) => {
    try {
      const sql = await db();
      const pm = canAssign(req.user);
      const f = readFields(req.body, { forAssign: pm });
      if (!f.job_no && !f.job_name) return res.status(400).json({ error: 'Pick a job, or type the job name.' });
      let designerId = pm ? parseInt(req.body && req.body.designer_id, 10) : req.user.id;
      if (!pm && !designerId) return res.status(400).json({ error: 'Not signed in as a designer.' });
      const d = designerId ? await designerOf(sql, designerId) : null;
      if (!d) return res.status(400).json({ error: pm ? 'Pick the designer.' : 'Only a designer (Design role) can add a task to their own list.' });
      const assigned = isoDate(req.body && req.body.assigned_date) || businessDateISO();
      const [t] = await sql`
        INSERT INTO design_tasks (job_id, job_no, job_name, company, designer_id, designer_name, assigned_by, priority,
                                  assigned_date, target_date, status, remarks, created_by, created_by_id)
        VALUES (${f.job_id}, ${f.job_no}, ${f.job_name}, ${f.company}, ${d.id}, ${d.name || d.email || ''}, ${f.assigned_by}, ${f.priority},
                ${assigned}, ${f.target_date}, 'todo', ${f.remarks}, ${actor(req)}, ${req.user.id || null})
        RETURNING *`;
      const self = Number(d.id) === Number(req.user.id);
      await addNote(sql, req, t.id, 'status', self ? 'Added this task to their list' : `Assigned to ${t.designer_name}`);
      await logAudit(sql, req, { action: 'design_task.create', entityType: 'design_task', entityId: t.id,
        summary: `Design task ${self ? 'added' : 'assigned to ' + t.designer_name}: ${jobLabel(t)}${t.priority === 'urgent' ? ' (URGENT)' : ''}` });
      if (!self) await pushToUser(sql, d.id, t.priority === 'urgent' ? 'URGENT design task' : 'New design task', `${jobLabel(t)}${t.target_date ? ' · target ' + t.target_date.split('-').reverse().join('/') : ''}`, 'dtask:' + t.id);
      res.json(t);
    } catch (err) { fail(res, err); }
  });

  // Change a task. Status / remarks: the PM or the task's own designer. The job, designer, priority, dates and who
  // gave it: the PM, or the designer on a task they added themselves.
  app.put('/api/design-tasks/:id(\\d+)', gate(u => canAssign(u) || canWork(u)), async (req, res) => {
    try {
      const sql = await db();
      const t = await getTask(sql, parseInt(req.params.id, 10));
      if (!t) return res.status(404).json({ error: 'Task not found' });
      if (!canEditTask(req.user, t)) return res.status(403).json({ error: 'Only the PM or this task\'s designer can change it.' });
      const pm = canAssign(req.user);
      const ownAdded = Number(t.created_by_id) === Number(req.user.id);
      const b = req.body || {};
      const next = { ...t };
      const changes = [];
      if ('status' in b) {
        if (!STATUSES.includes(b.status)) return res.status(400).json({ error: 'Unknown status' });
        if (b.status !== t.status) {
          next.status = b.status;
          next.completed_date = b.status === 'done' ? (isoDate(b.completed_date) || businessDateISO()) : null;
          changes.push(`Status: ${STATUS_LABEL[t.status] || t.status} → ${STATUS_LABEL[b.status]}`);
        }
      }
      if ('completed_date' in b && next.status === 'done' && isoDate(b.completed_date) && b.completed_date !== t.completed_date && pm) {
        next.completed_date = isoDate(b.completed_date); changes.push(`Completed date: ${next.completed_date}`);
      }
      if ('remarks' in b) { const r = longTxt(b.remarks, 500); if (r !== t.remarks) { next.remarks = r; changes.push('Remarks changed'); } }
      if (pm || ownAdded) {
        const f = readFields({ ...t, ...b }, { forAssign: pm });
        for (const k of ['job_id', 'job_no', 'job_name', 'company', 'assigned_by', 'priority', 'target_date']) {
          if (!(k in b)) continue;
          if (String(f[k] ?? '') !== String(t[k] ?? '')) { next[k] = f[k]; if (k !== 'job_id') changes.push(`${k.replace('_', ' ')}: ${f[k] || '—'}`); }
        }
        if ('assigned_date' in b && pm) {
          const a = isoDate(b.assigned_date);
          if (a && a !== t.assigned_date) { next.assigned_date = a; changes.push(`assigned date: ${a}`); }
        }
        if (pm && 'designer_id' in b && Number(b.designer_id) !== Number(t.designer_id)) {
          const d = await designerOf(sql, parseInt(b.designer_id, 10));
          if (!d) return res.status(400).json({ error: 'Pick the designer.' });
          next.designer_id = d.id; next.designer_name = d.name || d.email || '';
          changes.push(`Moved to ${next.designer_name}`);
        }
      }
      if (!next.job_no && !next.job_name) return res.status(400).json({ error: 'A task needs a job.' });
      if (!changes.length) return res.json(t);
      const [row] = await sql`
        UPDATE design_tasks SET job_id = ${next.job_id}, job_no = ${next.job_no}, job_name = ${next.job_name}, company = ${next.company},
          designer_id = ${next.designer_id}, designer_name = ${next.designer_name}, assigned_by = ${next.assigned_by},
          priority = ${next.priority}, assigned_date = ${next.assigned_date}, target_date = ${next.target_date},
          status = ${next.status}, completed_date = ${next.completed_date}, remarks = ${next.remarks}, updated_at = NOW()
        WHERE id = ${t.id} RETURNING *`;
      await addNote(sql, req, t.id, 'status', changes.join(' · '));
      await logAudit(sql, req, { action: 'design_task.update', entityType: 'design_task', entityId: t.id, summary: `Design task ${jobLabel(row)} (${row.designer_name}): ${changes.join(' · ')}` });
      if (next.designer_id !== t.designer_id && Number(next.designer_id) !== Number(req.user.id)) await pushToUser(sql, next.designer_id, 'Design task moved to you', jobLabel(row), 'dtask:' + t.id);
      res.json(row);
    } catch (err) { fail(res, err); }
  });

  // The PM sends a task back for changes, with the reason. It goes back on the designer's list as "Changes needed".
  app.post('/api/design-tasks/:id(\\d+)/send-back', gate(canAssign), async (req, res) => {
    try {
      const sql = await db();
      const t = await getTask(sql, parseInt(req.params.id, 10));
      if (!t) return res.status(404).json({ error: 'Task not found' });
      const reason = longTxt(req.body && req.body.reason, 1000);
      if (!reason) return res.status(400).json({ error: 'Write what needs to change.' });
      const [row] = await sql`UPDATE design_tasks SET status = 'changes', completed_date = NULL, sent_back = sent_back + 1, updated_at = NOW() WHERE id = ${t.id} RETURNING *`;
      await addNote(sql, req, t.id, 'sendback', reason);
      await logAudit(sql, req, { action: 'design_task.send_back', entityType: 'design_task', entityId: t.id, summary: `Design task sent back to ${t.designer_name}: ${jobLabel(t)} - ${reason}` });
      await pushToUser(sql, t.designer_id, 'Design task sent back for changes', `${jobLabel(t)} - ${reason.slice(0, 120)}`, 'dtask:' + t.id);
      res.json(row);
    } catch (err) { fail(res, err); }
  });

  // A note on a task: anyone who can see the tab can write one (both designers and the PM talk on the task).
  app.post('/api/design-tasks/:id(\\d+)/notes', gate(u => canAssign(u) || canWork(u)), async (req, res) => {
    try {
      const sql = await db();
      const t = await getTask(sql, parseInt(req.params.id, 10));
      if (!t) return res.status(404).json({ error: 'Task not found' });
      const text = longTxt(req.body && req.body.text, 2000);
      if (!text) return res.status(400).json({ error: 'Write the note first.' });
      await addNote(sql, req, t.id, 'note', text);
      await sql`UPDATE design_tasks SET updated_at = NOW() WHERE id = ${t.id}`;
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });

  // A file on a task (a proof, a client's artwork, a photo): sent as base64, kept in the database. Up to 3 MB.
  app.post('/api/design-tasks/:id(\\d+)/files', gate(u => canAssign(u) || canWork(u)), async (req, res) => {
    try {
      const sql = await db();
      const t = await getTask(sql, parseInt(req.params.id, 10));
      if (!t) return res.status(404).json({ error: 'Task not found' });
      if (!canEditTask(req.user, t)) return res.status(403).json({ error: 'Only the PM or this task\'s designer can attach files.' });
      const b = req.body || {};
      const name = txt(b.name, 160) || 'file';
      const mime = /^[\w.+-]+\/[\w.+-]+$/.test(String(b.mime || '')) ? String(b.mime) : 'application/octet-stream';
      const data = String(b.data || '').replace(/^data:[^,]*,/, '');
      if (!data || !/^[A-Za-z0-9+/=\s]+$/.test(data)) return res.status(400).json({ error: 'The file did not arrive.' });
      const size = Math.floor(data.replace(/\s/g, '').length * 3 / 4);
      if (size > MAX_FILE_BYTES) return res.status(400).json({ error: 'The file is over 3 MB. Send a smaller copy (a JPG or a compressed PDF).' });
      const [f] = await sql`INSERT INTO design_task_files (task_id, name, mime, size, data, by_name, by_id)
                            VALUES (${t.id}, ${name}, ${mime}, ${size}, ${data}, ${actor(req)}, ${req.user.id || null})
                            RETURNING id, name, mime, size, by_name, created_at`;
      await addNote(sql, req, t.id, 'file', `Attached ${name}`, f.id);
      await sql`UPDATE design_tasks SET updated_at = NOW() WHERE id = ${t.id}`;
      res.json(f);
    } catch (err) { fail(res, err); }
  });

  app.get('/api/design-tasks/files/:fid(\\d+)', gate(canSee), async (req, res) => {
    try {
      const sql = await db();
      const [f] = await sql`SELECT f.* FROM design_task_files f JOIN design_tasks t ON t.id = f.task_id AND t.deleted_at IS NULL
                            WHERE f.id = ${parseInt(req.params.fid, 10)} AND f.deleted_at IS NULL`;
      if (!f) return res.status(404).json({ error: 'File not found' });
      const buf = Buffer.from(f.data, 'base64');
      const safe = /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/i.test(f.mime);
      res.setHeader('Content-Type', safe ? f.mime : 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `${safe ? 'inline' : 'attachment'}; filename="${String(f.name).replace(/[^\w.() -]/g, '_')}"`);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.end(buf);
    } catch (err) { fail(res, err); }
  });

  app.delete('/api/design-tasks/files/:fid(\\d+)', gate(u => canAssign(u) || canWork(u)), async (req, res) => {
    try {
      const sql = await db();
      const [f] = await sql`SELECT id, task_id, name FROM design_task_files WHERE id = ${parseInt(req.params.fid, 10)} AND deleted_at IS NULL`;
      if (!f) return res.status(404).json({ error: 'File not found' });
      const t = await getTask(sql, f.task_id);
      if (!t || !canEditTask(req.user, t)) return res.status(403).json({ error: 'Not allowed' });
      await sql`UPDATE design_task_files SET deleted_at = NOW() WHERE id = ${f.id}`;
      await addNote(sql, req, t.id, 'status', `Removed file ${f.name}`);
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });

  // Remove a task (it stays in the Activity Log). The PM any task; a designer only a task they added themselves.
  app.delete('/api/design-tasks/:id(\\d+)', gate(u => canAssign(u) || canWork(u)), async (req, res) => {
    try {
      const sql = await db();
      const t = await getTask(sql, parseInt(req.params.id, 10));
      if (!t) return res.status(404).json({ error: 'Task not found' });
      const ownAdded = Number(t.created_by_id) === Number(req.user.id) && Number(t.designer_id) === Number(req.user.id);
      if (!canAssign(req.user) && !(canWork(req.user) && ownAdded)) return res.status(403).json({ error: 'Only the PM can remove a task the PM gave.' });
      await sql`UPDATE design_tasks SET deleted_at = NOW(), deleted_by = ${actor(req)} WHERE id = ${t.id}`;
      await logAudit(sql, req, { action: 'design_task.delete', entityType: 'design_task', entityId: t.id, summary: `Design task removed: ${jobLabel(t)} (${t.designer_name})` });
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });

  return { ensureSchema };
};
