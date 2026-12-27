'use strict';
// MIL jobs and their POs (owner, 2026-12-27): a MIL job card is stock - it is delivered on whatever POs come, and one PO may
// be delivered from several job cards. So "Partial" on a MIL job is the PO's, everywhere in the app: everything delivered
// on that P.O. No. against the PO Qty written in the PO Register - never the stock its job card still holds.
//
// milOpenPos() gives the POs of MIL products that are not fully delivered yet: { g: the MIL group's name, company, po, want,
// got, n: deliveries so far }. It reads every job, also those delivered long ago that the page does not load. The company's
// tolerance is left to the page (poEnough), as in the PO Register.
const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; };
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);

// Shade card copies are not cartons (as isShadeShipment in the page).
const twoDeliveries = j => ['new_product', 'repeat', 'design_change'].includes(j.job_type);
const cartonDeliveries = j => (Array.isArray(j.deliveries) ? j.deliveries : [])
  .filter(d => d && !(j.is_shade_card && (!twoDeliveries(j) || /^DC-\d+$/i.test(String(d.notes || '').trim()))));

function milOpenPos(jobs, lines) {
  // Which MIL a company's product belongs to: by its job cards' names, and the group's own product name.
  const groupOf = new Map();
  for (const j of jobs) if (j.group_name) for (const p of [j.name, j.group_name, j.group_product]) {
    const k = norm(j.client) + '|' + norm(p);
    if (norm(p) && !groupOf.has(k)) groupOf.set(k, j.group_name);
  }
  const pos = new Map();
  const at = (g, company, po) => {
    const k = norm(g) + '|' + norm(po);
    if (!pos.has(k)) pos.set(k, { g, company, po: norm(po), lines: 0, cards: [], got: 0, n: 0 });
    return pos.get(k);
  };
  for (const e of lines) {
    const g = groupOf.get(norm(e.company) + '|' + norm(e.product));
    if (g && norm(e.po_no)) at(g, e.company, e.po_no).lines += num(e.po_qty);
  }
  for (const j of jobs) {
    const g = j.group_name || groupOf.get(norm(j.client) + '|' + norm(j.name));
    if (!g) continue;
    if (norm(j.ref) && num(j.qty) > 0) at(g, j.client, j.ref).cards.push(num(j.qty));
    for (const d of cartonDeliveries(j)) {
      const po = norm(d.po_no) || norm(j.ref);
      if (!po) continue;
      const x = at(g, j.client, po);
      x.got += num(d.cartons); x.n++;
    }
  }
  const out = [];
  for (const x of pos.values()) {
    // No PO line: the PO Qty on the job card(s) made for it - once when each carries the whole PO's.
    const want = x.lines || (x.cards.every(q => q === x.cards[0]) ? x.cards[0] || 0 : sum(x.cards, q => q));
    if (want > 0 && x.got < want) out.push({ g: x.g, company: x.company, po: x.po, want, got: x.got, n: x.n });
  }
  return out;
}

async function loadMilOpenPos(sql) {
  const jobs = await sql`
    WITH mil AS (
      SELECT j.id, COALESCE(NULLIF(j.stock_group_name, ''), g.product) AS group_name, g.product AS group_product
      FROM jobs j LEFT JOIN stock_groups g ON g.id = j.group_job_id
      WHERE j.deleted_at IS NULL AND (COALESCE(j.stock_group_name, '') <> '' OR j.group_job_id IS NOT NULL)),
    names AS (SELECT DISTINCT lower(btrim(j.client)) AS c, lower(btrim(j.name)) AS n FROM jobs j JOIN mil ON mil.id = j.id)
    SELECT j.id, j.client, j.name, j.ref, j.qty, j.deliveries, j.is_shade_card, j.job_type, mil.group_name, mil.group_product
    FROM jobs j LEFT JOIN mil ON mil.id = j.id
    WHERE j.deleted_at IS NULL
      AND (mil.id IS NOT NULL OR (lower(btrim(j.client)), lower(btrim(j.name))) IN (SELECT c, n FROM names))`;
  const lines = await sql`SELECT company, product, po_no, po_qty FROM po_entries WHERE deleted_at IS NULL AND btrim(po_no) <> ''`;
  return milOpenPos(jobs, lines);
}

module.exports = { milOpenPos, loadMilOpenPos };
