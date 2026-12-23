// One plate set per plate size used (owner, 2026-12-23: "two types were used to make plates so it has 1 set of cd size
// and 1 set of sm74 size ... write the size with it based on its history"). The sets put on record from the jobs were one
// per product, most with no size; the Plate usage (Plate Store - Use, for a New / Old job) says which sizes a product's
// plates were really made in. plan() only works it out; run() writes it, once, all or nothing.
const BY = 'Before the app';

// Two brands of one plate are one size: "CTCP Plate SM-74, 745 x 605" by its measures, else by its name.
function sizeFamily(s) {
  if (!s) return '';
  const m = /(\d{3,4})\s*[x×*]\s*(\d{3,4})/i.exec(String(s.name || ''));
  return m ? [Number(m[1]), Number(m[2])].sort((a, b) => a - b).join('x') : String(s.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
const ms = v => { const t = new Date(v || 0).getTime(); return Number.isFinite(t) ? t : 0; };
function groupBy(rows, k) {
  const m = new Map();
  for (const r of rows || []) { if (!m.has(r[k])) m.set(r[k], []); m.get(r[k]).push(r); }
  return m;
}

// uses: { key, size_id, job_id, created_at, plate_names }; plates: every plate of those products, scrapped ones too.
// -> { plates: [{ id, set_no, size_id }] changed, sets: [{ key, set_no, size_id, job_id, at, plate_names }] to put on record }
function plan({ uses, plates, sizes }) {
  const fam = new Map((sizes || []).map(s => [Number(s.id), sizeFamily(s)]));
  const platesOf = groupBy(plates, 'product_key');
  const out = { plates: [], sets: [] };
  for (const [key, list] of groupBy(uses, 'key')) {
    const used = new Map();   // family -> its last use, and every job it was used for
    for (const u of list) {
      const f = fam.get(Number(u.size_id));
      if (!f) continue;
      const x = used.get(f) || { f, last: 0, jobs: new Set(), names: [] };
      if (u.job_id) x.jobs.add(Number(u.job_id));
      for (const n of String(u.plate_names || '').split(',').map(t => t.trim()).filter(Boolean)) if (!x.names.includes(n)) x.names.push(n);
      if (ms(u.created_at) >= x.last) Object.assign(x, { last: ms(u.created_at), size_id: Number(u.size_id), job_id: u.job_id || null });
      used.set(f, x);
    }
    const mine = platesOf.get(key) || [];
    // A set destroyed on purpose is not brought back; one destroyed with no size known could be any of them.
    const gone = mine.filter(p => p.status === 'scrapped' && p.scrap_reason === 'destroyed');
    if (gone.some(p => !p.size_id)) continue;
    const goneFams = new Set(gone.map(p => fam.get(Number(p.size_id))));
    const sets = [...groupBy(mine.filter(p => p.status === 'active' && p.set_no != null), 'set_no').entries()].map(([no, ps]) => {
      const sized = ps.find(p => p.size_id);
      return { was: Number(no), ps, f: sized ? fam.get(Number(sized.size_id)) || '?' : null, backfill: ps.every(p => p.made_by === BY),
        jobs: ps.map(p => Number(p.made_job_id)).filter(Boolean), at: Math.max(...ps.map(p => ms(p.made_at))) };
    }).sort((a, b) => a.was - b.was);
    const missing = new Map([...used].filter(([f]) => !goneFams.has(f) && !sets.some(s => s.f === f)));
    // A set with no size: the size used for its own job, else (one put on record from the jobs) the size used last.
    const size = new Map();
    for (const s of sets.filter(x => x.f === null).reverse()) {
      const left = [...missing.values()].sort((a, b) => b.last - a.last);
      const hit = left.find(x => s.jobs.some(j => x.jobs.has(j))) || (s.backfill || used.size === 1 ? left[0] : null);
      if (!hit) continue;
      s.f = hit.f;
      missing.delete(hit.f);
      for (const p of s.ps) size.set(p.id, hit.size_id);
    }
    // The sets keep their order; a new one goes before the first set last used after it - the newest set is the
    // product's plates.
    for (const s of sets) if (used.has(s.f)) s.at = s.backfill ? used.get(s.f).last : Math.max(s.at, used.get(s.f).last);
    const top = Math.max(0, ...mine.map(p => Number(p.set_no) || 0));
    const add = [...missing.values()].sort((a, b) => a.last - b.last).map(x => {
      const later = sets.find(s => s.at > x.last);
      return { x, before: later ? later.was : top + 1 };
    });
    // Every number moves up by the new sets that go before it (scrapped plates keep their place among them).
    const moved = no => no + add.filter(a => a.before <= no).length;
    add.forEach((a, i) => out.sets.push({ key, set_no: a.before + i, size_id: a.x.size_id, job_id: a.x.job_id, at: new Date(a.x.last).toISOString(), plate_names: a.x.names }));
    for (const p of mine) {
      const no = p.set_no == null ? null : moved(Number(p.set_no)), sz = size.has(p.id) ? size.get(p.id) : p.size_id;
      if (no !== p.set_no || sz !== p.size_id) out.plates.push({ id: p.id, set_no: no, size_id: sz });
    }
  }
  return out;
}

// namesOf(job, product): the names of all its plates (plateNamesOfJob). metaKey: claimed in the same transaction, so two
// servers starting together never write it twice.
async function run(sql, { namesOf, metaKey }) {
  const uses = await sql`
    SELECT x.* FROM (
      SELECT t.size_id, t.job_id, t.created_at, t.plate_names,
             COALESCE(NULLIF(lower(btrim(a.canonical)), ''), lower(regexp_replace(btrim(COALESCE(j.name, t.job_name, '')), '\\s+', ' ', 'g'))) AS key
        FROM plate_stock_tx t
        LEFT JOIN jobs j ON j.id = t.job_id
        LEFT JOIN finance.product_aliases a ON a.alias = lower(regexp_replace(btrim(COALESCE(j.name, t.job_name, '')), '\\s+', ' ', 'g'))
       WHERE t.change < 0 AND t.reason IN ('new-job', 'old-job') AND t.size_id IS NOT NULL) x
     WHERE x.key <> ''`;
  const usedKeys = [...new Set(uses.map(u => u.key))];
  const plates = await sql`
    SELECT id, product_key, product_name, status, scrap_reason, size_id, set_no, made_job_id, made_by, made_at
      FROM plates WHERE product_key = ANY(${usedKeys}::text[]) ORDER BY id`;
  const jobs = await sql`
    SELECT DISTINCT ON (x.k) x.* FROM (
      SELECT j.id, j.name, j.particulars,
             COALESCE(NULLIF(lower(btrim(a.canonical)), ''), lower(regexp_replace(btrim(j.name), '\\s+', ' ', 'g'))) AS k
        FROM jobs j
        LEFT JOIN finance.product_aliases a ON a.alias = lower(regexp_replace(btrim(j.name), '\\s+', ' ', 'g'))
       WHERE j.deleted_at IS NULL) x
     WHERE x.k = ANY(${usedKeys}::text[]) ORDER BY x.k, x.id DESC`;
  const products = await sql`SELECT key, name, colors, plate_colors FROM finance.products WHERE key = ANY(${usedKeys}::text[])`;
  const names = await sql`SELECT key, name FROM finance.product_names WHERE key = ANY(${usedKeys}::text[])`;
  const sizes = await sql`SELECT id, name FROM plate_sizes`;
  const J = new Map(jobs.map(r => [r.k, r])), P = new Map(products.map(r => [r.key, r])), N = new Map(names.map(r => [r.key, r.name]));
  const have = new Map(plates.map(p => [p.product_key, p.product_name]));
  // A job name typed by hand that is no product's is left alone.
  const p = plan({ uses: uses.filter(u => J.has(u.key) || P.has(u.key) || have.has(u.key)), plates, sizes });
  const add = [];
  for (const s of p.sets) {
    const all = namesOf(J.get(s.key) || {}, P.get(s.key));
    const name = N.get(s.key) || (P.get(s.key) || {}).name || have.get(s.key) || (J.get(s.key) || {}).name || s.key;
    for (const c of (all.length ? all : s.plate_names)) add.push({ k: s.key, n: name, c, s: s.size_id, j: s.job_id, no: s.set_no, t: s.at });
  }
  const changed = new Set(p.plates.map(x => x.id));
  const touched = [...new Set([...p.sets.map(s => s.key), ...plates.filter(x => changed.has(x.id)).map(x => x.product_key)])];
  const col = (rows, k) => rows.map(r => r[k]);
  const result = { sets: p.sets.length, plates: add.length, changed: p.plates.length, products: touched.length };
  await sql.transaction([
    sql`INSERT INTO schema_meta (key, value) VALUES (${metaKey}, ${JSON.stringify(result)})`,
    // What each changed plate was, so it can be put back.
    sql`INSERT INTO schema_meta (key, value) VALUES (${metaKey + '_before'}, ${JSON.stringify(plates.filter(x => changed.has(x.id)).map(x => [x.id, x.set_no, x.size_id]))})`,
    sql`UPDATE plates p SET set_no = u.no, size_id = u.s
          FROM unnest(${col(p.plates, 'id')}::int[], ${col(p.plates, 'set_no')}::int[], ${col(p.plates, 'size_id')}::int[]) AS u(id, no, s)
         WHERE p.id = u.id`,
    sql`UPDATE plate_events e SET size_id = p.size_id FROM plates p
         WHERE p.id = e.plate_id AND e.size_id IS NULL AND p.id = ANY(${col(p.plates, 'id')}::int[])`,
    sql`INSERT INTO plates (product_key, product_name, color_name, size_id, made_job_id, made_by, set_no, made_at)
        SELECT u.k, u.n, u.c, u.s, u.j, ${BY}, u.no, u.t
          FROM unnest(${col(add, 'k')}::text[], ${col(add, 'n')}::text[], ${col(add, 'c')}::text[], ${col(add, 's')}::int[],
                      ${col(add, 'j')}::int[], ${col(add, 'no')}::int[], ${col(add, 't')}::timestamptz[]) AS u(k, n, c, s, j, no, t)`,
    // The job is named on it only when the job has no set on record yet.
    sql`INSERT INTO plate_events (plate_id, product_key, job_id, action, reason, size_id, by_name, created_at)
        SELECT p.id, p.product_key,
               CASE WHEN EXISTS (SELECT 1 FROM plate_events x WHERE x.job_id = p.made_job_id AND x.action IN ('made', 'reused')) THEN NULL ELSE p.made_job_id END,
               'made', 'before-app', p.size_id, p.made_by, p.made_at
          FROM plates p
         WHERE p.made_by = ${BY} AND p.product_key = ANY(${touched}::text[]) AND NOT EXISTS (SELECT 1 FROM plate_events e WHERE e.plate_id = p.id)`,
    // The product's plate size, where it has none: its newest set's.
    sql`UPDATE finance.products f SET plate_colors = COALESCE(f.plate_colors, '{}'::jsonb) || jsonb_build_object('__size', s.name)
          FROM (SELECT DISTINCT ON (product_key) product_key, size_id FROM plates
                 WHERE status = 'active' AND set_no IS NOT NULL AND product_key = ANY(${touched}::text[])
                 ORDER BY product_key, set_no DESC, size_id NULLS LAST) t
          JOIN plate_sizes s ON s.id = t.size_id
         WHERE f.key = t.product_key AND COALESCE(f.plate_colors->>'__size', '') = ''`,
  ]);
  return result;
}
module.exports = { plan, run, sizeFamily };
