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
//   design_tasks_work       - the designers' login: add tasks, remarks, tick done (any designer's list)
// Designers (owner, 2026-12-13): both designers share ONE login, so a designer is a NAME on a list the PM keeps
// (design_designers), not a user. A task's designer_id is that list's id.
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
  // The designer side (their own list, the designer PIN) is only for a Design login (owner, 2026-12-23: the CEO,
  // given "a designer" in the Access Register, was asked for a designer PIN). Any other login with it just looks.
  const canWork = u => isSA(u) || (userHasBtn(u, 'design_tasks_work') && userHasRole(u, 'design'));
  // The designers share one login, so the designers' login works on every designer's tasks; the PM too.
  const canEditTask = (u, t) => !!t && (canAssign(u) || canWork(u));
  // The job, dates, description and the task itself: only the person who added it (or a Super Admin). So a designer
  // cannot change a task the PM gave, and the PM cannot change a task a designer added - each stays with its author
  // (owner, 2026-12-21). Status and remarks still move for anyone who can edit, so the designer can mark Done.
  const canEditFields = (u, t) => !!t && (isSA(u) || (u && Number(t.created_by_id) === Number(u.id)));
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
      if (m && m.value === 'v6') return;   // bump with every schema change below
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
      // v2: the designer names list. Tasks made in v1 pointed at a user: each such designer becomes a name, once.
      await sql`
        CREATE TABLE IF NOT EXISTS design_designers (
          id         SERIAL PRIMARY KEY,
          name       TEXT NOT NULL,
          sort       INTEGER NOT NULL DEFAULT 0,
          created_by TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          deleted_at TIMESTAMPTZ,
          deleted_by TEXT
        )`;
      // v3 (owner, 2026-12-13): each designer name can have a 3-digit PIN, like the operators' codes. On the shared
      // design login the designer types it, and their own list opens.
      await sql`ALTER TABLE design_designers ADD COLUMN IF NOT EXISTS pin TEXT`;
      // v4 (owner, 2026-12-14): a description for each task, besides the job.
      await sql`ALTER TABLE design_tasks ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''`;
      // v5 (owner, 2026-12-14): the PM puts each designer's list in order by dragging the rows - the top one is the
      // first priority. Replaces the Urgent mark. Open tasks start in the order the list showed before.
      await sql`ALTER TABLE design_tasks ADD COLUMN IF NOT EXISTS sort_order INTEGER`;
      // v6 (owner, 2026-12-22): one PIN. A designer who entered their own PIN on the shared login (Users > Employees)
      // is that designer here too - no second PIN. person_id links the name on this list to the employee.
      await sql`ALTER TABLE design_designers ADD COLUMN IF NOT EXISTS person_id INTEGER`;
      if (!m || !['v5', 'v6'].includes(m.value)) {
        await sql`
          UPDATE design_tasks t SET sort_order = o.rn FROM (
            SELECT id, ROW_NUMBER() OVER (PARTITION BY designer_id ORDER BY (priority = 'urgent') DESC,
                   COALESCE(target_date, '9999') ASC, assigned_date ASC, id ASC)::int AS rn
            FROM design_tasks WHERE deleted_at IS NULL AND status <> 'done') o
          WHERE t.id = o.id AND t.sort_order IS NULL`;
      }
      if (!m || !['v2', 'v3', 'v4', 'v5', 'v6'].includes(m.value)) {
        const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM design_designers`;
        if (!n) {
          const olds = await sql`SELECT designer_id, MAX(designer_name) AS name FROM design_tasks WHERE designer_id IS NOT NULL GROUP BY designer_id ORDER BY designer_id`;
          if (olds.length) {
            await sql`UPDATE design_tasks SET designer_id = -designer_id WHERE designer_id > 0`;
            for (const o of olds) {
              const [d] = await sql`INSERT INTO design_designers (name, created_by) VALUES (${o.name || 'Designer'}, 'from v1') RETURNING id`;
              await sql`UPDATE design_tasks SET designer_id = ${d.id} WHERE designer_id = ${-o.designer_id}`;
            }
          }
        }
      }
      await sql`INSERT INTO schema_meta (key, value) VALUES ('design_tasks_schema', 'v6')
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

  const TASK_COLS = 'id, job_id, job_no, job_name, company, description, designer_id, designer_name, assigned_by, priority, sort_order, assigned_date, target_date, status, completed_date, remarks, sent_back, created_by, created_by_id, created_at, updated_at';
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
    if (!id) return null;
    const [d] = await sql`SELECT id, name FROM design_designers WHERE id = ${id} AND deleted_at IS NULL`;
    return d || null;
  }
  // Every user with the Design role (the designers' shared login) - for the push alert.
  async function designUserIds(sql) {
    const rows = await sql`SELECT id, role, roles, blocked_at FROM users`;
    return rows.filter(u => !u.blocked_at && (Array.isArray(u.roles) && u.roles.length ? u.roles : [u.role]).includes('design')).map(u => u.id);
  }
  // Everyone who can open the Design Tasks tab (PM, admins, CEO, the designers' login...).
  async function viewerUserIds(sql) {
    const rows = await sql`SELECT id, role, roles, blocked_at FROM users`;
    return rows.filter(u => !u.blocked_at).filter(u => {
      const roles = Array.isArray(u.roles) && u.roles.length ? u.roles : [u.role];
      return canSee({ ...u, roles });
    }).map(u => u.id);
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
  // The next place at the bottom of a designer's list.
  async function bottomOf(sql, designerId) {
    const [{ n }] = await sql`SELECT COALESCE(MAX(sort_order), 0)::int + 1 AS n FROM design_tasks WHERE designer_id = ${designerId} AND deleted_at IS NULL AND status <> 'done'`;
    return n;
  }
  const jobLabel = t => [t.job_no, t.job_name].filter(Boolean).join(' · ') || String(t.description || '').slice(0, 80) || ('Task #' + t.id);
  const cleanPin = v => { const s = String(v == null ? '' : v).trim(); return /^\d{3}$/.test(s) ? s : null; };
  // Who is working on the shared design login. Once any designer has a PIN, the designers' login must send one
  // (X-Designer-Pin header, or designer_pin in the body / query) and may change only that designer's tasks.
  // The PM is never asked. Returns { designer } or { error, status }.
  async function pinUser(sql, req) {
    if (canAssign(req.user)) return { designer: null };
    const mine = await personDesigner(sql, req);
    if (mine) return { designer: mine };
    const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM design_designers WHERE deleted_at IS NULL AND pin IS NOT NULL AND pin <> ''`;
    if (!n) return { designer: null };
    const pin = cleanPin(req.headers['x-designer-pin'] || (req.body && req.body.designer_pin) || (req.query && req.query.designer_pin));
    const [d] = pin ? await sql`SELECT id, name FROM design_designers WHERE deleted_at IS NULL AND pin = ${pin}` : [];
    if (!d) return { status: 403, error: 'Enter your designer PIN first.' };
    return { designer: d };
  }
  // One PIN (owner, 2026-12-22): the employee who entered their own PIN on the shared login is their name on the
  // designers' list - found by the link, else by the same name (then linked). A Designer employee not on the list
  // yet goes on it. Anyone else (no person, or not a designer) gets null and the old 3-digit PIN still applies.
  async function personDesigner(sql, req) {
    const pid = req.user && req.user.person_id;
    if (!pid) return null;
    let [d] = await sql`SELECT id, name FROM design_designers WHERE deleted_at IS NULL AND person_id = ${pid} ORDER BY id LIMIT 1`;
    if (d) return d;
    const name = txt(req.user.person_name, 60);
    if (!name) return null;
    // Only a Designer employee is a designer here (the list follows Users > Employees).
    const [p] = await sql`SELECT job_role FROM floor_people WHERE id = ${pid} AND active`;
    if (!p || p.job_role !== 'designer') return null;
    [d] = await sql`SELECT id, name FROM design_designers WHERE deleted_at IS NULL AND person_id IS NULL AND lower(name) = lower(${name}) ORDER BY id LIMIT 1`;
    if (d) { await sql`UPDATE design_designers SET person_id = ${pid} WHERE id = ${d.id}`; return d; }
    [d] = await sql`INSERT INTO design_designers (name, sort, created_by, person_id)
                    VALUES (${name}, (SELECT COALESCE(MAX(sort), 0) + 1 FROM design_designers), ${name}, ${pid}) RETURNING id, name`;
    await logAudit(sql, req, { action: 'design_designer.create', entityType: 'design_designer', entityId: d.id, summary: `Designer added: ${d.name} (entered their PIN)` });
    return d;
  }
  // One designers list (owner, 2026-12-22: "this designer adding from designer task and from employee should be same
  // thing"): every employee whose job is Designer (Users > Employees) is on this list, linked by person_id - an older
  // name here with the same spelling is linked, not doubled. A renamed employee is renamed here (and on their tasks).
  // One no longer a Designer (or no longer an employee) comes off it once they have no open tasks.
  async function syncDesignersWithEmployees(sql) {
    let emps;
    try { emps = await sql`SELECT id, name FROM floor_people WHERE active AND job_role = 'designer'`; } catch (e) { return; }   // no Employees yet
    const rows = await sql`SELECT id, name, person_id FROM design_designers WHERE deleted_at IS NULL`;
    for (const e of emps) {
      let d = rows.find(r => r.person_id === e.id);
      if (!d) {
        d = rows.find(r => !r.person_id && String(r.name).trim().toLowerCase() === String(e.name).trim().toLowerCase());
        if (d) { await sql`UPDATE design_designers SET person_id = ${e.id} WHERE id = ${d.id}`; d.person_id = e.id; }
      }
      if (!d) {
        const [n] = await sql`INSERT INTO design_designers (name, sort, created_by, person_id)
                              VALUES (${e.name}, (SELECT COALESCE(MAX(sort), 0) + 1 FROM design_designers), 'Users > Employees', ${e.id}) RETURNING id, name, person_id`;
        rows.push(n);
      } else if (d.name !== e.name) {
        await sql`UPDATE design_designers SET name = ${e.name} WHERE id = ${d.id}`;
        await sql`UPDATE design_tasks SET designer_name = ${e.name} WHERE designer_id = ${d.id}`;
        d.name = e.name;
      }
    }
    // A designer on this list who is not an employee yet (added here before the lists were one) goes into Users >
    // Employees as a Designer - so the Admin finds them there and only adds the code, login and PIN.
    for (const d of rows.filter(r => !r.person_id)) {
      const [same] = await sql`SELECT id, job_role FROM floor_people WHERE active AND lower(name) = lower(${d.name})`;
      if (same) continue;   // someone of that name with another job: left as they are
      const [p] = await sql`INSERT INTO floor_people (name, job_role) VALUES (${d.name}, 'designer') RETURNING id`;
      await sql`UPDATE design_designers SET person_id = ${p.id} WHERE id = ${d.id}`;
      d.person_id = p.id; emps.push({ id: p.id, name: d.name });
    }
    const ids = new Set(emps.map(e => e.id));
    for (const d of rows.filter(r => r.person_id && !ids.has(r.person_id))) {
      const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM design_tasks WHERE designer_id = ${d.id} AND deleted_at IS NULL AND status <> 'done'`;
      if (!n) await sql`UPDATE design_designers SET deleted_at = NOW(), deleted_by = 'Users > Employees (no longer a Designer)' WHERE id = ${d.id}`;
    }
  }
  async function pinTaken(sql, pin, exceptId) {
    const [x] = await sql`SELECT name FROM design_designers WHERE deleted_at IS NULL AND pin = ${pin} AND id <> ${exceptId || 0}`;
    return x ? x.name : '';
  }

  // The designers: the names list the PM keeps (owner, 2026-12-13: the two designers share one login).
  app.get('/api/design-tasks/designers', gate(canSee), async (req, res) => {
    try {
      const sql = await db();
      try { await syncDesignersWithEmployees(sql); } catch (e) { console.error('designers <- employees:', e.message); }
      const rows = await sql`SELECT id, name, pin, person_id FROM design_designers WHERE deleted_at IS NULL ORDER BY sort, id`;
      const pm = canAssign(req.user);
      // The designer who entered their own PIN on the login: their list opens with no second PIN.
      const meDesigner = pm ? null : await personDesigner(sql, req);
      const all = meDesigner && !rows.some(r => r.id === meDesigner.id)
        ? await sql`SELECT id, name, pin, person_id FROM design_designers WHERE deleted_at IS NULL ORDER BY sort, id` : rows;
      // Only the PM sees the PINs. employee: on Users > Employees (they use their own 4-digit PIN there).
      const list = all.map(r => pm ? { id: r.id, name: r.name, pin: r.pin || '', employee: !!r.person_id } : { id: r.id, name: r.name, has_pin: !!r.pin, employee: !!r.person_id });
      res.json({ designers: list, me: req.user.id || null, me_designer: meDesigner, today: businessDateISO(), pins_on: all.some(r => !!r.pin),
        can: { assign: pm, work: canWork(req.user) } });
    } catch (err) { fail(res, err); }
  });
  // The PIN pad on the shared design login: which designer is this?
  app.post('/api/design-tasks/designers/verify', gate(canSee), async (req, res) => {
    try {
      const sql = await db();
      const pin = cleanPin(req.body && req.body.pin);
      const [d] = pin ? await sql`SELECT id, name FROM design_designers WHERE deleted_at IS NULL AND pin = ${pin}` : [];
      if (!d) return res.status(400).json({ error: 'PIN not recognised' });
      res.json(d);
    } catch (err) { fail(res, err); }
  });
  app.post('/api/design-tasks/designers', gate(canAssign), async (req, res) => {
    try {
      const sql = await db();
      const name = txt(req.body && req.body.name, 60);
      if (!name) return res.status(400).json({ error: 'Type the designer\'s name.' });
      try { await syncDesignersWithEmployees(sql); } catch (e) { console.error('designers <- employees:', e.message); }
      const [dup] = await sql`SELECT id FROM design_designers WHERE deleted_at IS NULL AND lower(name) = lower(${name})`;
      if (dup) return res.status(400).json({ error: 'That name is already on the list.' });
      const rawPin = String((req.body && req.body.pin) || '').trim();
      const pin = rawPin ? cleanPin(rawPin) : null;
      if (rawPin && !pin) return res.status(400).json({ error: 'The PIN is 3 digits.' });
      if (pin) { const who = await pinTaken(sql, pin, 0); if (who) return res.status(400).json({ error: `${who} already has that PIN.` }); }
      // The same list as Users > Employees: a designer added here is an employee too (job Designer) - the Admin gives
      // them their code, the app login and their PIN there. Someone already there with another job is not taken over.
      let personId = null;
      try {
        const [emp] = await sql`SELECT id, name, job_role FROM floor_people WHERE active AND lower(name) = lower(${name})`;
        if (emp && emp.job_role !== 'designer') return res.status(400).json({ error: `${emp.name} is in Users > Employees with another job - make their job Designer there, and they join this list.` });
        personId = emp ? emp.id : (await sql`INSERT INTO floor_people (name, job_role) VALUES (${name}, 'designer') RETURNING id`)[0].id;
      } catch (e) { console.error('designer -> employee:', e.message); }
      const [d] = await sql`INSERT INTO design_designers (name, pin, sort, created_by, person_id) VALUES (${name}, ${pin}, (SELECT COALESCE(MAX(sort), 0) + 1 FROM design_designers), ${actor(req)}, ${personId}) RETURNING id, name, pin`;
      await logAudit(sql, req, { action: 'design_designer.create', entityType: 'design_designer', entityId: d.id, summary: `Designer added: ${d.name}${personId ? ' (also in Users > Employees as a Designer)' : ''}` });
      res.json(d);
    } catch (err) { fail(res, err); }
  });
  app.put('/api/design-tasks/designers/:id(\\d+)', gate(canAssign), async (req, res) => {
    try {
      const sql = await db();
      const d = await designerOf(sql, parseInt(req.params.id, 10));
      if (!d) return res.status(404).json({ error: 'Designer not found' });
      const b = req.body || {};
      if ('pin' in b) {
        const raw = String(b.pin || '').trim();
        const pin = raw ? cleanPin(raw) : null;
        if (raw && !pin) return res.status(400).json({ error: 'The PIN is 3 digits.' });
        if (pin) { const who = await pinTaken(sql, pin, d.id); if (who) return res.status(400).json({ error: `${who} already has that PIN.` }); }
        await sql`UPDATE design_designers SET pin = ${pin} WHERE id = ${d.id}`;
        await logAudit(sql, req, { action: 'design_designer.pin', entityType: 'design_designer', entityId: d.id, summary: `Designer PIN ${pin ? 'set' : 'cleared'}: ${d.name}` });
      }
      if ('name' in b) {
        const name = txt(b.name, 60);
        if (!name) return res.status(400).json({ error: 'Type the designer\'s name.' });
        if (name !== d.name) {
          // The employee is the same person: renamed there too (and on the machines they are on).
          const [link] = await sql`SELECT person_id FROM design_designers WHERE id = ${d.id}`;
          if (link && link.person_id) {
            try {
              const [clash] = await sql`SELECT name FROM floor_people WHERE active AND lower(name) = lower(${name}) AND id <> ${link.person_id}`;
              if (clash) return res.status(400).json({ error: `${clash.name} is already in Users > Employees - pick another name.` });
              const [was] = await sql`SELECT name FROM floor_people WHERE id = ${link.person_id}`;
              await sql`UPDATE floor_people SET name = ${name} WHERE id = ${link.person_id}`;
              const lc = String((was && was.name) || '').trim().toLowerCase();
              if (lc) for (const m of await sql`SELECT id, persons FROM operators`) {
                const list = Array.isArray(m.persons) ? m.persons : [];
                if (!list.some(x => x && String(x.name || '').trim().toLowerCase() === lc)) continue;
                await sql`UPDATE operators SET persons = ${JSON.stringify(list.map(x => x && String(x.name || '').trim().toLowerCase() === lc ? { ...x, name } : x))} WHERE id = ${m.id}`;
              }
            } catch (e) { console.error('designer rename -> employee:', e.message); }
          }
          await sql`UPDATE design_designers SET name = ${name} WHERE id = ${d.id}`;
          await sql`UPDATE design_tasks SET designer_name = ${name} WHERE designer_id = ${d.id}`;
          await logAudit(sql, req, { action: 'design_designer.rename', entityType: 'design_designer', entityId: d.id, summary: `Designer renamed: ${d.name} → ${name}` });
        }
      }
      const [row] = await sql`SELECT id, name, pin FROM design_designers WHERE id = ${d.id}`;
      res.json(row);
    } catch (err) { fail(res, err); }
  });
  // Off the list: their tab goes; their tasks stay in History. Open tasks must be moved or done first.
  app.delete('/api/design-tasks/designers/:id(\\d+)', gate(canAssign), async (req, res) => {
    try {
      const sql = await db();
      const d = await designerOf(sql, parseInt(req.params.id, 10));
      if (!d) return res.status(404).json({ error: 'Designer not found' });
      const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM design_tasks WHERE designer_id = ${d.id} AND deleted_at IS NULL AND status <> 'done'`;
      if (n) return res.status(400).json({ error: `${d.name} still has ${n} open task${n === 1 ? '' : 's'}. Tick them done or move them to another designer first.` });
      // A Designer employee: the list follows Users > Employees, so they come off it there (change their job, or
      // remove them) - else the next look would put them back.
      try {
        const [emp] = await sql`SELECT fp.name FROM design_designers dd JOIN floor_people fp ON fp.id = dd.person_id WHERE dd.id = ${d.id} AND fp.active AND fp.job_role = 'designer'`;
        if (emp) return res.status(400).json({ error: `${emp.name} is a Designer in Users > Employees. Change their job there (or remove them there) and they leave this list.` });
      } catch (e) { /* no Employees yet */ }
      await sql`UPDATE design_designers SET deleted_at = NOW(), deleted_by = ${actor(req)} WHERE id = ${d.id}`;
      await logAudit(sql, req, { action: 'design_designer.delete', entityType: 'design_designer', entityId: d.id, summary: `Designer removed: ${d.name}` });
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });

  // Tasks. Default (the board): every task not done, plus those done since ?since (default: 7 days back).
  // History: ?from=&to= - every task that was on a list in that period (assigned on or before `to`, not finished before
  // `from`). Optional ?designer=.
  app.get('/api/design-tasks', gate(canSee), async (req, res) => {
    try {
      const sql = await db();
      const from = isoDate(req.query.from), to = isoDate(req.query.to);
      // Owner, 2026-12-13: a designer signed in with their PIN sees only their own tasks (lists, history, print).
      const who = await pinUser(sql, req);
      if (who.error) return res.json({ today: businessDateISO(), tasks: [], need_pin: true });
      const designer = who.designer ? who.designer.id : (parseInt(req.query.designer, 10) || null);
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
      // Always the designer's current name (a rename also rewrites the tasks; this covers any that were missed).
      const names = new Map((await sql`SELECT id, name FROM design_designers`).map(d => [d.id, d.name]));
      res.json({ today: businessDateISO(), tasks: rows.map(r => {
        const o = {}; for (const k of TASK_COLS.split(', ')) o[k] = r[k];
        if (names.has(r.designer_id)) o.designer_name = names.get(r.designer_id);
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
      description: longTxt(b.description, 500),
    };
    return out;
  }

  // New task. The PM picks the designer; a designer adds one to their own list.
  app.post('/api/design-tasks', gate(u => canAssign(u) || canWork(u)), async (req, res) => {
    try {
      const sql = await db();
      const pm = canAssign(req.user);
      const who = await pinUser(sql, req);
      if (who.error) return res.status(who.status).json({ error: who.error, need_pin: true });
      const f = readFields(req.body, { forAssign: pm });
      // Owner, 2026-12-14: the job is optional - a task may be just a description.
      if (!f.job_no && !f.job_name && !f.description) return res.status(400).json({ error: 'Type a job or a description.' });
      // A designer signed in with their PIN adds to their own list only.
      const d = who.designer || await designerOf(sql, parseInt(req.body && req.body.designer_id, 10));
      if (!d) return res.status(400).json({ error: 'Pick the designer.' });
      const assigned = isoDate(req.body && req.body.assigned_date) || businessDateISO();
      const pos = await bottomOf(sql, d.id);
      const [t] = await sql`
        INSERT INTO design_tasks (job_id, job_no, job_name, company, description, designer_id, designer_name, assigned_by, priority, sort_order,
                                  assigned_date, target_date, status, remarks, created_by, created_by_id)
        VALUES (${f.job_id}, ${f.job_no}, ${f.job_name}, ${f.company}, ${f.description}, ${d.id}, ${d.name}, ${f.assigned_by}, ${f.priority}, ${pos},
                ${assigned}, ${f.target_date}, 'todo', ${f.remarks}, ${who.designer ? who.designer.name : actor(req)}, ${req.user.id || null})
        RETURNING *`;
      const self = !pm;
      await addNote(sql, req, t.id, 'status', self ? 'Added this task to their list' : `Assigned to ${t.designer_name}`);
      await logAudit(sql, req, { action: 'design_task.create', entityType: 'design_task', entityId: t.id,
        summary: `Design task ${self ? 'added' : 'assigned to ' + t.designer_name}: ${jobLabel(t)}${t.priority === 'urgent' ? ' (URGENT)' : ''}` });
      if (!self) for (const uid of await designUserIds(sql)) await pushToUser(sql, uid, t.priority === 'urgent' ? `URGENT design task for ${d.name}` : `New design task for ${d.name}`, `${jobLabel(t)}${t.target_date ? ' · target ' + t.target_date.split('-').reverse().join('/') : ''}`, 'dtask:' + t.id);
      res.json(t);
    } catch (err) { fail(res, err); }
  });

  // The PM's priority order for one designer's list (owner, 2026-12-14): ids top to bottom, the top is done first.
  app.put('/api/design-tasks/order', gate(canAssign), async (req, res) => {
    try {
      const sql = await db();
      const d = await designerOf(sql, parseInt(req.body && req.body.designer_id, 10));
      if (!d) return res.status(400).json({ error: 'Pick the designer.' });
      const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(x => parseInt(x, 10)).filter(Boolean);
      const open = await sql`SELECT id FROM design_tasks WHERE designer_id = ${d.id} AND deleted_at IS NULL AND status <> 'done' ORDER BY sort_order NULLS LAST, id`;
      const known = new Set(open.map(r => r.id));
      // Tasks the page didn't know about (added meanwhile) keep their place at the bottom.
      const order = [...new Set(ids.filter(id => known.has(id)))];
      for (const r of open) if (!order.includes(r.id)) order.push(r.id);
      await sql`UPDATE design_tasks t SET sort_order = o.pos FROM UNNEST(${order}::int[]) WITH ORDINALITY AS o(id, pos) WHERE t.id = o.id`;
      await logAudit(sql, req, { action: 'design_task.order', entityType: 'design_designer', entityId: d.id, summary: `Design tasks put in order for ${d.name}` });
      res.json({ ok: true, ids: order });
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
      const who = await pinUser(sql, req);
      if (who.error) return res.status(who.status).json({ error: who.error, need_pin: true });
      if (who.designer && Number(t.designer_id) !== Number(who.designer.id)) return res.status(403).json({ error: `This is ${t.designer_name}'s task - only ${t.designer_name} or the PM can change it.` });
      const ownAdded = true;   // one shared designers' login: they may edit every field of a task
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
      // Fields that change what the task IS - only the one who added it (or a Super Admin). The quiet reject below
      // keeps a designer / PM from changing the other role's task on a stale open modal (owner, 2026-12-21).
      if (canEditFields(req.user, t)) {
        const f = readFields({ ...t, ...b }, { forAssign: pm });
        for (const k of ['job_id', 'job_no', 'job_name', 'company', 'description', 'assigned_by', 'priority', 'target_date']) {
          if (!(k in b)) continue;
          if (String(f[k] ?? '') !== String(t[k] ?? '')) { next[k] = f[k]; if (k !== 'job_id') changes.push(`${k.replace('_', ' ')}: ${f[k] || '—'}`); }
        }
        if ('assigned_date' in b) {
          const a = isoDate(b.assigned_date);
          if (a && a !== t.assigned_date) { next.assigned_date = a; changes.push(`assigned date: ${a}`); }
        }
        if ('designer_id' in b && b.designer_id && !who.designer && Number(b.designer_id) !== Number(t.designer_id)) {
          const d = await designerOf(sql, parseInt(b.designer_id, 10));
          if (!d) return res.status(400).json({ error: 'Pick the designer.' });
          next.designer_id = d.id; next.designer_name = d.name; next.sort_order = await bottomOf(sql, d.id);
          changes.push(`Moved to ${next.designer_name}`);
        }
      }
      if (!next.job_no && !next.job_name && !next.description) return res.status(400).json({ error: 'A task needs a job or a description.' });
      if (!changes.length) return res.json(t);
      const [row] = await sql`
        UPDATE design_tasks SET job_id = ${next.job_id}, job_no = ${next.job_no}, job_name = ${next.job_name}, company = ${next.company}, description = ${next.description},
          designer_id = ${next.designer_id}, designer_name = ${next.designer_name}, assigned_by = ${next.assigned_by},
          priority = ${next.priority}, sort_order = ${next.sort_order}, assigned_date = ${next.assigned_date}, target_date = ${next.target_date},
          status = ${next.status}, completed_date = ${next.completed_date}, remarks = ${next.remarks}, updated_at = NOW()
        WHERE id = ${t.id} RETURNING *`;
      await addNote(sql, req, t.id, 'status', changes.join(' · '));
      // Owner, 2026-12-13: a task ticked done alerts everyone who can see Design Tasks (PM, CEO, admins...).
      if (row.status === 'done' && t.status !== 'done') {
        const late = row.target_date && row.completed_date > row.target_date
          ? Math.round((Date.parse(row.completed_date + 'T00:00:00Z') - Date.parse(row.target_date + 'T00:00:00Z')) / 864e5) : 0;
        const title = `\u2705 ${row.designer_name} finished a design task`;
        const body = `${jobLabel(row)}${row.company ? ' · ' + row.company : ''}${late ? ` · ${late} day${late === 1 ? '' : 's'} late` : ''}`;
        for (const uid of await viewerUserIds(sql)) await pushToUser(sql, uid, title, body, 'dtask:' + row.id);
      }
      await logAudit(sql, req, { action: 'design_task.update', entityType: 'design_task', entityId: t.id, summary: `Design task ${jobLabel(row)} (${row.designer_name}): ${changes.join(' · ')}` });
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
      for (const uid of await designUserIds(sql)) await pushToUser(sql, uid, `Design task sent back to ${t.designer_name}`, `${jobLabel(t)} - ${reason.slice(0, 120)}`, 'dtask:' + t.id);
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
      // Only the person who added the task can remove it; the PM cannot remove a designer's task, the designer cannot
      // remove a task the PM gave. A Super Admin can remove any task. (Owner, 2026-12-21.)
      const who = await pinUser(sql, req);
      if (who.error) return res.status(who.status).json({ error: who.error, need_pin: true });
      if (!canEditFields(req.user, t)) return res.status(403).json({ error: 'Only the one who added this task can remove it.' });
      if (who.designer && Number(t.designer_id) !== Number(who.designer.id)) return res.status(403).json({ error: `This is ${t.designer_name}'s task - only ${t.designer_name} can touch it.` });
      await sql`UPDATE design_tasks SET deleted_at = NOW(), deleted_by = ${actor(req)} WHERE id = ${t.id}`;
      await logAudit(sql, req, { action: 'design_task.delete', entityType: 'design_task', entityId: t.id, summary: `Design task removed: ${jobLabel(t)} (${t.designer_name})` });
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });

  return { ensureSchema };
};
