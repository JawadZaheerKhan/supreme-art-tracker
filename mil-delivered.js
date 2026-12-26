// A MIL job at Ready whose cartons have all shipped is Delivered (2026-12-26, E-1550). A delivery closes a job only at the
// moment it is recorded. A MIL job with no PO Qty closes at its Ready qty (before that is written, its unit cartons), so one
// delivered first and its Ready qty written or corrected afterwards stayed at Ready to Deliver with nothing left to ship.
// Every save that can change that figure now looks again.
module.exports = ({ STAGES, deliveryTargetQty, sumDeliveryCartons, isShadeOnly, businessStamp, logAudit, logSystemAudit }) => {
  const READY = STAGES.length - 2, DONE = STAGES.length - 1;

  function shippedOut(job) {
    if (!job || !(job.stock_group_name || job.group_job_id) || isShadeOnly(job) || (job.stage_index || 0) !== READY) return false;
    const stages = (job.stages && typeof job.stages === 'object') ? job.stages : {};
    if (stages[READY] && stages[READY].status === 'blocked') return false;
    const shipped = sumDeliveryCartons(job.deliveries);
    const booked = parseFloat(String(job.qty || '').replace(/[^0-9.\-]/g, '')) || 0;
    const target = deliveryTargetQty(job, READY, stages, booked);
    return shipped > 0 && target > 0 && shipped >= target;
  }

  // The stage only: nothing about the deliveries or the numbers changes. Returns the job as saved, or null.
  async function close(sql, job, by) {
    const time = businessStamp(), at = new Date().toISOString();
    const shipped = sumDeliveryCartons(job.deliveries).toLocaleString();
    const stages = { ...(job.stages || {}) };
    stages[READY] = { ...(stages[READY] || {}), status: 'done', by, time, at, reopened: false };
    stages[DONE] = { status: 'done', notes: '', by, time, at };
    const line = { stage: STAGES[DONE], status: 'done', notes: `All ${shipped} cartons were already delivered`, by: `${by} (${STAGES[DONE]})`, time };
    const [u] = await sql`
      UPDATE jobs SET stage_index = ${DONE}, stages = ${JSON.stringify(stages)},
             log = (CASE WHEN jsonb_typeof(log) = 'array' THEN log ELSE '[]'::jsonb END) || ${JSON.stringify([line])}::jsonb
       WHERE id = ${job.id} AND stage_index = ${READY} AND deleted_at IS NULL RETURNING *`;
    return u || null;
  }
  const auditOf = job => ({ action: 'job.stage', entityType: 'job', entityId: job.id,
    summary: `Job E-${job.id} moved to Delivered - all ${sumDeliveryCartons(job.deliveries).toLocaleString()} cartons were already delivered` });

  // After a save. Only when this save is what made it complete: a delivered job the PM sent back to Ready by hand stays
  // there. The save itself never fails on it.
  async function afterSave(sql, req, before, after, by) {
    if (!after || !shippedOut(after) || shippedOut(before)) return after;
    try {
      const u = await close(sql, after, by || 'unknown');
      if (!u) return after;
      await logAudit(sql, req, auditOf(u));
      return u;
    } catch (e) { console.error('MIL job to Delivered:', e.message); return after; }
  }

  // The ones already stuck, once.
  async function closeStuck(sql) {
    const rows = await sql`SELECT * FROM jobs WHERE deleted_at IS NULL AND stage_index = ${READY}
                              AND (COALESCE(stock_group_name, '') <> '' OR group_job_id IS NOT NULL)`;
    const ids = [];
    for (const job of rows) {
      if (!shippedOut(job)) continue;
      const u = await close(sql, job, 'System');
      if (!u) continue;
      ids.push(u.id);
      await logSystemAudit(sql, auditOf(u));
    }
    return ids;
  }
  return { shippedOut, afterSave, closeStuck };
};
