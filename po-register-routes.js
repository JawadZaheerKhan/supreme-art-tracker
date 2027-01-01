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

const { loadMilOpenPos } = require('./mil-pos');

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
      // The product's Item Code on the PO line (owner, 2026-12-28: "so we know which item it is").
      await sql`ALTER TABLE po_entries ADD COLUMN IF NOT EXISTS item_code TEXT NOT NULL DEFAULT ''`;
      // The batch the PO line is for (owner, 2026-12-30): written under the product; two batches are two rows.
      await sql`ALTER TABLE po_entries ADD COLUMN IF NOT EXISTS batch_no TEXT NOT NULL DEFAULT ''`;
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
    po_date: isoDate(b.po_date) || null, item_code: txt(b.item_code, 60), batch_no: txt(b.batch_no, 60),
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
  // A PO line with no Batch No. takes its job card's (owner, 2026-12-30: "why havent it picked batch number from the
  // job card") - one line (entryId), or every line once.
  async function batchFromJob(sql, entryId) {
    const one = entryId ? parseInt(entryId, 10) || null : null;
    return sql`
      UPDATE po_entries e SET batch_no = x.bno
      FROM (SELECT e2.id, (SELECT btrim(j.bno) FROM jobs j WHERE j.deleted_at IS NULL AND e2.job_ids @> to_jsonb(j.id)
                             AND btrim(COALESCE(j.bno, '')) <> '' ORDER BY j.id LIMIT 1) AS bno
            FROM po_entries e2 WHERE e2.deleted_at IS NULL AND btrim(COALESCE(e2.batch_no, '')) = ''
              AND (${one}::int IS NULL OR e2.id = ${one}::int)) x
      WHERE e.id = x.id AND x.bno IS NOT NULL
      RETURNING e.id, e.batch_no`;
  }
  async function batchFromJobsOnce(sql) {
    const [done] = await sql`SELECT 1 FROM schema_meta WHERE key = 'po_batch_from_jobs_v1'`;
    if (done) return;
    await batchFromJob(sql);
    await sql`INSERT INTO schema_meta (key, value) VALUES ('po_batch_from_jobs_v1', NOW()::TEXT) ON CONFLICT (key) DO NOTHING`;
  }

  // The job card routes (server.js) call it for the one job they saved.
  if (app.locals) app.locals.syncPoDue = async (sql, jobId) => { await ensureSchema(); return syncPoDue(sql, jobId); };

  // A job card's own edits reach its PO line (owner, 2026-12-22: "the pm changed it to another job but it didnt got
  // update in the tab ... made job card from here with po qty 240000 but then changed it to 80000 but it didnt got
  // updated here"). The line and its job card are one order:
  //  - the job card made into another product or company: it is no longer this line's - taken off it (the line is
  //    open again; the job card shows by itself, or under the line it now matches);
  //  - the line's only job card gets a new Qty or P.O. No.: the line takes it.
  // (The other way - a PO line's qty edited - does not change the job card: its sheets / paper follow the job's qty.)
  const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : null; };
  const sameOrder = (e, j) => norm(e.product) === norm(j.name) && norm(e.company) === norm(j.client);
  // (owner, 2026-12-23: "i added a po with a name - then i changed its name in the job card but it didnt got updated
  // here") The line's ONLY job card is the order: its new name / company / Qty / P.O. No. all go onto the line. Only a
  // line split over two job cards loses the one made into another product (E-2037 on the isopreg line).
  const liveOthers = async (sql, e, id) => (await sql`SELECT id FROM jobs WHERE deleted_at IS NULL AND id <> ${id}
    AND id IN (SELECT (x #>> '{}')::int FROM jsonb_array_elements(${JSON.stringify(e.job_ids || [])}::jsonb) x)`);
  async function syncPoFromJob(sql, req, before, after) {
    if (!after || !after.id) return;
    const id = Number(after.id);
    const b = before || after;
    const linked = await sql`SELECT * FROM po_entries WHERE deleted_at IS NULL AND job_ids @> ${JSON.stringify([id])}::jsonb`;
    // A line it belongs to by its P.O. No. (made the usual way, the line has no job card of its own) - as it was before
    // this save, else as it is now.
    let matched = [];
    if (!linked.length) {
      const open = await sql`SELECT * FROM po_entries WHERE deleted_at IS NULL AND job_ids = '[]'::jsonb ORDER BY id`;
      const hit = j => open.find(e => norm(j.ref) && norm(e.po_no) === norm(j.ref) && sameOrder(e, j));
      const m = hit(b) || hit(after);
      if (m) matched = [m];
    }
    const movedAway = norm(b.name) !== norm(after.name) || norm(b.client) !== norm(after.client);
    for (const e of [...linked, ...matched]) {
      const isLinked = linked.includes(e);
      if ((await liveOthers(sql, e, id)).length) {
        // A split line: the job card made into another product or company comes off it.
        if (isLinked && !sameOrder(e, after) && movedAway) {
          const ids = (Array.isArray(e.job_ids) ? e.job_ids : []).map(Number).filter(x => x !== id);
          await sql`UPDATE po_entries SET job_ids = ${JSON.stringify(ids)}::jsonb, updated_at = NOW() WHERE id = ${e.id}`;
          await logAudit(sql, req, { action: 'po.unlink', entityType: 'po_entry', entityId: e.id,
            summary: `PO Register: E-${id} is now "${after.name}"${norm(b.client) !== norm(after.client) ? ` for ${after.client}` : ''} - taken off ${say(e)} (it has its other job card)` });
        }
        continue;
      }
      const set = {};
      if (movedAway && norm(after.name) && norm(after.name) !== norm(e.product)) set.product = String(after.name).trim().slice(0, 300);
      if (movedAway && norm(after.client) && norm(after.client) !== norm(e.company)) set.company = String(after.client).trim().slice(0, 200);
      if (String(after.qty || '').trim() && num(after.qty) !== num(b.qty) && num(after.qty) !== num(e.po_qty)) set.po_qty = String(after.qty).trim().slice(0, 40);
      if (String(after.ref || '').trim() && norm(after.ref) !== norm(b.ref) && norm(after.ref) !== norm(e.po_no)) set.po_no = String(after.ref).trim().slice(0, 80);
      if (String(after.bno || '').trim() && norm(after.bno) !== norm(e.batch_no) && (norm(after.bno) !== norm(b.bno) || !norm(e.batch_no))) set.batch_no = String(after.bno).trim().slice(0, 60);
      if (!Object.keys(set).length) continue;
      // A line matched by its P.O. No. is linked now, so it stays this job card's whatever changes next.
      const [n] = await sql`UPDATE po_entries SET product = COALESCE(${set.product || null}, product), company = COALESCE(${set.company || null}, company),
          po_qty = COALESCE(${set.po_qty || null}, po_qty), po_no = COALESCE(${set.po_no || null}, po_no), batch_no = COALESCE(${set.batch_no || null}, batch_no),
          job_ids = CASE WHEN job_ids @> ${JSON.stringify([id])}::jsonb THEN job_ids ELSE job_ids || ${JSON.stringify([id])}::jsonb END, updated_at = NOW()
        WHERE id = ${e.id} RETURNING *`;
      const what = [set.product ? `product "${e.product}" -> "${set.product}"` : '', set.company ? `company ${e.company} -> ${set.company}` : '',
        set.po_qty ? `PO qty ${e.po_qty || '-'} -> ${set.po_qty}` : '', set.po_no ? `P.O. No. ${e.po_no || '-'} -> ${set.po_no}` : '',
        set.batch_no ? `Batch No. ${e.batch_no || '-'} -> ${set.batch_no}` : ''].filter(Boolean).join(', ');
      await logAudit(sql, req, { action: 'po.update', entityType: 'po_entry', entityId: e.id, summary: `PO Register: from job card E-${id} - ${what} (${say(n)})` });
    }
  }
  if (app.locals) app.locals.syncPoFromJob = async (sql, req, before, after) => { await ensureSchema(); return syncPoFromJob(sql, req, before, after); };

  // A job card made with Create Job or Duplicate - not "Make Job Card" - takes the open PO line it is for (owner,
  // 2026-12-29: "a po is added but job is made from create job or from duplicate ... that po remain there without job
  // which it should not"). The page matched only the exact same company, product and P.O. No., so a job with the P.O.
  // No. left out or written another way, or the name a little different, stood by itself and the line stayed open.
  // A line fits: the same company; the same P.O. No. (spaces, case and dashes aside - owner, 2026-12-29: "it shouldnt
  // get connected if the po number doesnt match"; a job with none connects once its P.O. No. is written); and the same
  // product (spaces, case and dashes aside) or the same Item Code. Several fit: the same name first, then the oldest PO.
  // The job takes the line's Item Code when it has none.
  const loose = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
  // The same name: the same words in any order (owner, 2026-12-29: "FLOSURE 0.4MG CAP HARMONIZED" is "FLOSURE CAP
  // 0.4MG HARMONIZED") - every word, so "50s" and "50" stay two products.
  const words = s => String(s == null ? '' : s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).sort().join(' ');
  const sameName = (a, b) => !!loose(a) && (loose(a) === loose(b) || words(a) === words(b));
  function poLineFits(e, j) {
    if (!loose(e.company) || loose(e.company) !== loose(j.client)) return false;
    if (!loose(e.po_no) || loose(e.po_no) !== loose(j.ref)) return false;
    // Another batch is another order line (owner, 2026-12-30) - only when both have one written.
    if (loose(e.batch_no) && loose(j.bno) && loose(e.batch_no) !== loose(j.bno)) return false;
    const sameCode = !!loose(e.item_code) && loose(e.item_code) === loose(j.jobcode);
    return sameName(e.product, j.name) || sameCode;
  }
  const fitOrder = j => (a, b) => {
    const k = e => sameName(e.product, j.name) ? 0 : 1;
    if (k(a) !== k(b)) return k(a) - k(b);
    const da = String(a.po_date || '') || new Date(a.created_at).toISOString().slice(0, 10), db = String(b.po_date || '') || new Date(b.created_at).toISOString().slice(0, 10);
    return da < db ? -1 : da > db ? 1 : a.id - b.id;
  };
  async function linkJobToOpenPo(sql, req, job, how) {
    if (!job || !job.id || job.deleted_at || job.is_shade_card) return null;
    const id = Number(job.id);
    const [already] = await sql`SELECT id FROM po_entries WHERE deleted_at IS NULL AND job_ids @> ${JSON.stringify([id])}::jsonb LIMIT 1`;
    if (already) return null;
    const open = await sql`SELECT * FROM po_entries WHERE deleted_at IS NULL AND job_ids = '[]'::jsonb ORDER BY id`;
    const e = open.filter(x => poLineFits(x, job)).sort(fitOrder(job))[0];
    if (!e) return null;
    const [n] = await sql`UPDATE po_entries SET job_ids = ${JSON.stringify([id])}::jsonb, updated_at = NOW()
      WHERE id = ${e.id} AND deleted_at IS NULL AND job_ids = '[]'::jsonb RETURNING *`;
    if (!n) return null;   // another job card took it a moment ago
    const fill = [];
    const [bt] = await batchFromJob(sql, n.id);   // the job card's Batch No. when the line has none
    if (bt) { n.batch_no = bt.batch_no; fill.push(`Batch No. ${bt.batch_no} from the job card`); }
    if (!String(job.jobcode || '').trim() && String(e.item_code || '').trim()) {
      await sql`UPDATE jobs SET jobcode = ${String(e.item_code).trim()} WHERE id = ${id} AND btrim(COALESCE(jobcode, '')) = ''`;
      fill.push(`Item Code ${String(e.item_code).trim()} put on the job card`);
    }
    await logAudit(sql, req, { action: 'po.link', entityType: 'po_entry', entityId: e.id,
      summary: `PO Register: job card E-${id} (${how}) is ${say(n)}${fill.length ? ' - ' + fill.join(', ') : ''}` });
    try { await syncPoDue(sql, id); } catch (er) { console.error('po due sync:', er.message); }
    return n;
  }
  // The other way (owner, 2026-12-29: "thats why i added item code so that if name doesnt match item code shall match
  // it .. but po must match first"): a PO line added or edited - its P.O. No. or Item Code written - takes the job card
  // made for it already: the same company and P.O. No., and the same name or Item Code, with no PO line of its own.
  // A name is never matched loosely beyond spaces, case, dashes and word order ("50s" and "50" are two products).
  async function linkOpenPoToJob(sql, req, e, how) {
    if (!e || e.deleted_at || (Array.isArray(e.job_ids) && e.job_ids.length) || !loose(e.po_no)) return e;
    const cands = (await sql`SELECT id, name, client, ref, jobcode, bno, is_shade_card, deleted_at FROM jobs j
        WHERE deleted_at IS NULL AND NOT COALESCE(is_shade_card, false)
          AND lower(regexp_replace(COALESCE(ref, ''), '[^a-zA-Z0-9]', '', 'g')) = ${loose(e.po_no)}
          AND NOT EXISTS (SELECT 1 FROM po_entries x WHERE x.deleted_at IS NULL AND x.job_ids @> to_jsonb(j.id))
        ORDER BY id`).filter(j => poLineFits(e, j));
    const j = cands.find(x => sameName(e.product, x.name)) || cands[0];
    if (!j) return e;
    const open = await sql`SELECT * FROM po_entries WHERE deleted_at IS NULL AND job_ids = '[]'::jsonb ORDER BY id`;
    const best = open.filter(x => poLineFits(x, j)).sort(fitOrder(j))[0];   // the job is this line's, not another open one's
    if (!best || best.id !== e.id) return e;
    return (await linkJobToOpenPo(sql, req, j, how)) || e;
  }
  // The job routes (server.js) call it for a job card just made - not one made from a PO line (Make Job Card links it) -
  // and for one saved (its P.O. No. written later).
  if (app.locals) app.locals.linkJobToPo = async (sql, req, job, how) => { await ensureSchema(); return linkJobToOpenPo(sql, req, job, how || 'made with Create Job / Duplicate'); };

  // Once (2026-12-29; again with names in any word order - v3c), for the job cards made so: an open line takes the
  // first job card that fits it (its P.O. No. first of all) and has no line.
  async function reconcileOnceV3(sql, req) {
    const [done] = await sql`SELECT 1 FROM schema_meta WHERE key = 'po_from_jobs_v3c'`;
    if (done) return;
    const open = await sql`SELECT * FROM po_entries WHERE deleted_at IS NULL AND job_ids = '[]'::jsonb ORDER BY COALESCE(po_date, to_char(created_at, 'YYYY-MM-DD')), id`;
    if (open.length) {
      const free = await sql`SELECT id, name, client, ref, jobcode, bno, is_shade_card, created_at, deleted_at FROM jobs j
        WHERE deleted_at IS NULL AND NOT COALESCE(is_shade_card, false) AND created_at > NOW() - INTERVAL '120 days'
          AND NOT EXISTS (SELECT 1 FROM po_entries e WHERE e.deleted_at IS NULL AND e.job_ids @> to_jsonb(j.id))
        ORDER BY id`;
      const used = new Set();
      for (const e of open) {
        const fits = free.filter(j => !used.has(j.id) && poLineFits(e, j));
        const j = fits.find(x => sameName(e.product, x.name)) || fits[0];   // the same name first, then the first one made
        if (!j) continue;
        // Only when this line is the job's best fit among the open lines (else the job is another line's).
        const best = open.filter(x => !x._taken && poLineFits(x, j)).sort(fitOrder(j))[0];
        if (!best || best.id !== e.id) continue;
        if (await linkJobToOpenPo(sql, req, j, 'made with Create Job / Duplicate, found later')) { used.add(j.id); e._taken = true; }
      }
    }
    await sql`INSERT INTO schema_meta (key, value) VALUES ('po_from_jobs_v3c', NOW()::TEXT) ON CONFLICT (key) DO NOTHING`;
  }

  // Once, for what was changed before this: a line's job card that is now another product or company comes off it
  // when the line still has another job card of its own (a split - E-2035 / E-2037); a line's only job card whose Qty
  // was changed after the line gives the line its Qty.
  async function reconcileOnce(sql, req) {
    const [done] = await sql`SELECT 1 FROM schema_meta WHERE key = 'po_from_jobs_v1'`;
    if (done) return;
    for (const e of await sql`SELECT * FROM po_entries WHERE deleted_at IS NULL AND jsonb_array_length(job_ids) > 0`) {
      const ids = (Array.isArray(e.job_ids) ? e.job_ids : []).map(Number);
      const js = await sql`SELECT id, name, client, qty, updated_at FROM jobs WHERE deleted_at IS NULL AND id = ANY(${ids})`;
      const same = js.filter(j => sameOrder(e, j)), away = js.filter(j => !sameOrder(e, j));
      if (same.length && away.length) {
        await sql`UPDATE po_entries SET job_ids = ${JSON.stringify(ids.filter(x => !away.some(j => j.id === x)))}::jsonb WHERE id = ${e.id}`;
        await logAudit(sql, req, { action: 'po.unlink', entityType: 'po_entry', entityId: e.id,
          summary: `PO Register: ${away.map(j => `E-${j.id} (now "${j.name}")`).join(', ')} taken off ${say(e)} - changed to another product` });
      }
      if (same.length === 1 && !away.length) {
        const j = same[0];
        if (String(j.qty || '').trim() && num(j.qty) !== num(e.po_qty) && new Date(j.updated_at) > new Date(e.updated_at)) {
          await sql`UPDATE po_entries SET po_qty = ${String(j.qty).trim().slice(0, 40)} WHERE id = ${e.id}`;
          await logAudit(sql, req, { action: 'po.update', entityType: 'po_entry', entityId: e.id,
            summary: `PO Register: PO qty ${e.po_qty || '-'} -> ${String(j.qty).trim()} from its job card E-${j.id} (changed there) - ${say(e)}` });
        }
      }
    }
    await sql`INSERT INTO schema_meta (key, value) VALUES ('po_from_jobs_v1', NOW()::TEXT) ON CONFLICT (key) DO NOTHING`;
  }
  // Once more (2026-12-23), now that a line's only job card renames it: a line whose only job card has another name or
  // company takes them; a line's only job card that a rename took off it (yesterday's rule) goes back onto it.
  async function reconcileOnceV2(sql, req) {
    const [done] = await sql`SELECT 1 FROM schema_meta WHERE key = 'po_from_jobs_v2'`;
    if (done) return;
    const take = async (e, j, how) => {
      const [n] = await sql`UPDATE po_entries SET product = ${String(j.name).trim()}, company = ${String(j.client).trim()},
          job_ids = CASE WHEN job_ids @> ${JSON.stringify([j.id])}::jsonb THEN job_ids ELSE job_ids || ${JSON.stringify([j.id])}::jsonb END
        WHERE id = ${e.id} RETURNING *`;
      await logAudit(sql, req, { action: 'po.update', entityType: 'po_entry', entityId: e.id,
        summary: `PO Register: ${how} E-${j.id} - product "${e.product}" -> "${j.name}"${norm(e.company) !== norm(j.client) ? `, company ${e.company} -> ${j.client}` : ''} (${say(n)})` });
    };
    const ok = j => j && norm(j.name) && norm(j.client);
    let unlinks = [];
    try { unlinks = await sql`SELECT entity_id, summary FROM audit_log WHERE action = 'po.unlink' AND entity_type = 'po_entry' AND summary LIKE '%is now%' ORDER BY id DESC`; } catch (er) { unlinks = []; }
    for (const a of unlinks) {
      const m = /E-(\d+) is now/.exec(a.summary || ''); if (!m) continue;
      const [e] = await sql`SELECT * FROM po_entries WHERE id = ${a.entity_id} AND deleted_at IS NULL AND job_ids = '[]'::jsonb`;
      const [j] = await sql`SELECT id, name, client FROM jobs WHERE id = ${Number(m[1])} AND deleted_at IS NULL`;
      if (!e || !ok(j)) continue;
      const [elsewhere] = await sql`SELECT 1 FROM po_entries WHERE deleted_at IS NULL AND job_ids @> ${JSON.stringify([j.id])}::jsonb`;
      if (!elsewhere) await take(e, j, 'back onto its job card');
    }
    for (const e of await sql`SELECT * FROM po_entries WHERE deleted_at IS NULL AND jsonb_array_length(job_ids) > 0`) {
      const ids = (Array.isArray(e.job_ids) ? e.job_ids : []).map(Number);
      const js = await sql`SELECT id, name, client FROM jobs WHERE deleted_at IS NULL AND id = ANY(${ids})`;
      if (js.length === 1 && ok(js[0]) && !sameOrder(e, js[0])) await take(e, js[0], 'the name of its only job card');
    }
    await sql`INSERT INTO schema_meta (key, value) VALUES ('po_from_jobs_v2', NOW()::TEXT) ON CONFLICT (key) DO NOTHING`;
  }
  const say = e =>`PO ${e.po_no || '(no number)'}${e.po_date ? ' of ' + e.po_date : ''} · ${e.product}${e.item_code ? ' (' + e.item_code + ')' : ''}${e.batch_no ? ' · batch ' + e.batch_no : ''} · ${e.company}${e.po_qty ? ' · qty ' + e.po_qty : ''}${e.delivery_date ? ' · delivery ' + e.delivery_date : ''}`;

  app.get('/api/po-register', requireAuth, async (req, res) => {
    try {
      if (!canSee(req.user)) return res.status(403).json({ error: 'Not allowed - PO Register access required' });
      await ensureSchema();
      const sql = getDb();
      try { await reconcileOnce(sql, req); } catch (e) { console.error('po from jobs (once):', e.message); }
      try { await reconcileOnceV2(sql, req); } catch (e) { console.error('po from jobs (once, v2):', e.message); }
      try { await reconcileOnceV3(sql, req); } catch (e) { console.error('po from jobs (once, v3):', e.message); }
      try { await batchFromJobsOnce(sql); } catch (e) { console.error('po batch from jobs (once):', e.message); }
      // Job cards made since the last look (the usual way, same company / product / P.O. No.) get their PO date.
      try { await syncPoDue(sql); } catch (e) { console.error('po due sync:', e.message); }
      const entries = await sql`SELECT * FROM po_entries WHERE deleted_at IS NULL ORDER BY id`;
      const [f] = await sql`SELECT value FROM schema_meta WHERE key = 'po_register_from'`;
      res.json({ entries, from: (f && f.value) || null, short_names: await shortNames(sql), can_edit: canEdit(req.user) });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  // The open POs of MIL products, for "Partial" on MIL jobs in every tab (owner, 2026-12-27) - so for all staff, like the
  // job list, not only those who may open the PO Register. Clients' own page doesn't ask for it.
  app.get('/api/mil-open-pos', requireAuth, async (req, res) => {
    try {
      if (userHasRole(req.user, 'client')) return res.json([]);
      await ensureSchema();
      res.json(await loadMilOpenPos(getDb()));
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  });

  app.post('/api/po-register', requireAuth, async (req, res) => {
    try {
      if (!canEdit(req.user)) return res.status(403).json({ error: 'Not allowed - PO Register edit access required' });
      await ensureSchema();
      const sql = getDb();
      const f = fields(req.body || {});
      if (!f.company || !f.product) return res.status(400).json({ error: 'Pick the company and the product.' });
      const [e] = await sql`INSERT INTO po_entries (company, product, po_no, po_qty, delivery_date, notes, created_by, po_date, item_code, batch_no)
        VALUES (${f.company}, ${f.product}, ${f.po_no}, ${f.po_qty}, ${f.delivery_date}, ${f.notes}, ${actor(req)},
          COALESCE(${f.po_date}, to_char(NOW() AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD')), ${f.item_code}, ${f.batch_no}) RETURNING *`;
      await logAudit(sql, req, { action: 'po.create', entityType: 'po_entry', entityId: e.id, summary: `PO Register: added ${say(e)}` });
      let out = e;
      try { out = await linkOpenPoToJob(sql, req, e, 'made before its PO line was added'); } catch (er) { console.error('job for new po line:', er.message); }
      try { await syncPoDue(sql); } catch (er) { console.error('po due sync:', er.message); }
      res.json(out);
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
      // A line that had its job card only by its P.O. No. (made the usual way) keeps it when the line's product,
      // company or P.O. No. is changed: it is linked first.
      if (!(Array.isArray(was.job_ids) && was.job_ids.length) && norm(was.po_no)
          && (norm(f.product) !== norm(was.product) || norm(f.company) !== norm(was.company) || norm(f.po_no) !== norm(was.po_no))) {
        const cands = (await sql`SELECT id, name, client, ref FROM jobs WHERE deleted_at IS NULL AND lower(trim(COALESCE(ref, ''))) = ${norm(was.po_no)} ORDER BY id`)
          .filter(j => sameOrder(was, j));
        for (const j of cands) {
          const [taken] = await sql`SELECT 1 FROM po_entries WHERE deleted_at IS NULL AND job_ids @> ${JSON.stringify([j.id])}::jsonb`;
          if (taken) continue;
          await sql`UPDATE po_entries SET job_ids = ${JSON.stringify([j.id])}::jsonb WHERE id = ${id}`;
          was.job_ids = [j.id];
          break;
        }
      }
      const [e] = await sql`UPDATE po_entries SET company = ${f.company}, product = ${f.product}, po_no = ${f.po_no}, po_qty = ${f.po_qty},
          delivery_date = ${f.delivery_date}, notes = ${f.notes}, po_date = COALESCE(${f.po_date}, po_date), item_code = ${f.item_code}, batch_no = ${f.batch_no}, updated_at = NOW() WHERE id = ${id} RETURNING *`;
      // A new P.O. No. goes onto its job cards too (one that still had the old number, or none).
      let jobs = [];
      if (f.po_no !== was.po_no) {
        jobs = await sql`UPDATE jobs SET ref = ${f.po_no}
          WHERE deleted_at IS NULL AND id IN (SELECT (x #>> '{}')::int FROM jsonb_array_elements(COALESCE(${JSON.stringify(was.job_ids || [])}::jsonb, '[]'::jsonb)) x)
            AND COALESCE(ref, '') IN (${was.po_no || ''}, '')
          RETURNING id, ref`;
      }
      // A new Batch No. goes onto its job cards the same way (one with the old batch, or none).
      let batched = [];
      if (f.batch_no && f.batch_no !== (was.batch_no || '')) {
        batched = await sql`UPDATE jobs SET bno = ${f.batch_no}
          WHERE deleted_at IS NULL AND id IN (SELECT (x #>> '{}')::int FROM jsonb_array_elements(COALESCE(${JSON.stringify(was.job_ids || [])}::jsonb, '[]'::jsonb)) x)
            AND COALESCE(bno, '') IN (${was.batch_no || ''}, '')
          RETURNING id, bno`;
      }
      await logAudit(sql, req, { action: 'po.update', entityType: 'po_entry', entityId: id, summary: `PO Register: ${say(was)} → ${say(e)}${jobs.length ? ` (P.O. No. on ${jobs.map(j => 'E-' + j.id).join(', ')} too)` : ''}${batched.length ? ` (Batch No. on ${batched.map(j => 'E-' + j.id).join(', ')} too)` : ''}` });
      let out = e;
      try { out = await linkOpenPoToJob(sql, req, e, 'found when its PO line was edited'); } catch (er) { console.error('job for edited po line:', er.message); }
      try { await syncPoDue(sql); } catch (er) { console.error('po due sync:', er.message); }
      res.json({ entry: out, jobs, batched });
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
      try { const [bt] = await batchFromJob(sql, id); if (bt) e.batch_no = bt.batch_no; } catch (er) { console.error('po batch from job:', er.message); }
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
      const [j] = await sql`UPDATE jobs SET ref = ${poNo} WHERE id = ${jobId} RETURNING *`;
      await logAudit(sql, req, { action: 'job.update', entityType: 'job', entityId: jobId,
        summary: `P.O. No. ${was.ref ? `changed from ${was.ref} to` : 'set to'} ${poNo} (from the PO Register)` });
      // Its open PO line with this P.O. No. takes it now (owner, 2026-12-29).
      let linked = null;
      try { linked = await linkJobToOpenPo(sql, req, j, 'its P.O. No. written in the PO Register'); } catch (er) { console.error('po line for job:', er.message); }
      const [now] = linked ? await sql`SELECT jobcode FROM jobs WHERE id = ${jobId}` : [j];   // the line's Item Code may be on it now
      res.json({ id: j.id, ref: j.ref, jobcode: now ? now.jobcode : j.jobcode, linked: linked ? linked.id : null });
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
