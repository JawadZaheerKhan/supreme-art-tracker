'use strict';
// Database connection: Neon on Vercel, plain Postgres on the VPS (Dec 2026 move to Hostinger + Coolify).
//
// The Neon driver talks to Neon over HTTPS and cannot reach an ordinary Postgres server, so the VPS uses
// `pg` over a normal TCP connection pool. Both give the rest of the code the SAME `sql` function:
//   sql`SELECT ... ${value}`        tagged query  -> array of row objects
//   sql('SELECT ... $1', [value])   plain query   -> array of row objects
//   sql.transaction([sql`...`, ...]) all-or-nothing -> array of each query's rows
// so no route needs to know which one it is running on.
//
// Which driver: a *.neon.tech host uses Neon, anything else uses pg. DB_DRIVER=neon|pg overrides that.
// Values come back identically from both: `pg` uses the same type parsers the Neon driver bundles
// (bigint/numeric as strings, date/timestamp as Date, json parsed) - checked when this was written.
// Dates of type `date` become a Date at the server's local midnight in BOTH drivers, so the server must
// run in UTC like Vercel does: keep TZ unset or TZ=UTC on the VPS (Asia/Karachi would shift dates).
const { neon } = require('@neondatabase/serverless');

function driverFor(url) {
  const forced = String(process.env.DB_DRIVER || '').toLowerCase();
  if (forced === 'neon' || forced === 'pg') return forced;
  try { return /\.neon\.tech$/i.test(new URL(url).hostname) ? 'neon' : 'pg'; }
  catch { return 'neon'; }
}

function connect(url) {
  return driverFor(url) === 'pg' ? pgSql(url) : neon(url);
}

// One pool per database URL for the life of the server process (the VPS server is long-running, unlike
// Vercel's functions), shared by every request.
const pools = new Map();
function poolFor(url) {
  let pool = pools.get(url);
  if (!pool) {
    const { Pool } = require('pg');  // loaded only on the VPS, so Vercel's cold starts don't pay for it
    pool = new Pool({
      connectionString: url,
      max: Number(process.env.PG_POOL_MAX) || 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
    // An idle connection dropped (e.g. Postgres restarted): the pool replaces it on the next query.
    // Without this listener the error would crash the whole server.
    pool.on('error', e => console.error('pg pool:', e.message));
    pools.set(url, pool);
  }
  return pool;
}

// A query that runs only when awaited, like the Neon driver's. sql.transaction() relies on this: it is
// handed queries that have NOT run yet and runs them itself, inside BEGIN ... COMMIT on one connection.
class PgQuery {
  constructor(pool, text, values) { this.pool = pool; this.text = text; this.values = values; this._p = null; }
  runOn(client) { return client.query(this.text, this.values).then(rowsOf); }
  then(ok, fail) { if (!this._p) this._p = this.runOn(this.pool); return this._p.then(ok, fail); }
  catch(fail) { return this.then(undefined, fail); }
  finally(fn) { return this.then(v => { fn(); return v; }, e => { fn(); throw e; }); }
  get [Symbol.toStringTag]() { return 'PgQuery'; }
}

// A query with no parameters goes over Postgres' simple protocol, which returns one result per statement.
function rowsOf(r) { return Array.isArray(r) ? (r.length ? r[r.length - 1].rows : []) : r.rows; }

function pgSql(url) {
  const pool = poolFor(url);
  const sql = (first, ...rest) => {
    if (Array.isArray(first) && Array.isArray(first.raw)) {  // sql`...${v}...`
      let text = first[0];
      for (let i = 1; i < first.length; i++) text += '$' + i + first[i];
      return new PgQuery(pool, text, rest);
    }
    if (typeof first === 'string') return new PgQuery(pool, first, rest[0] || []);  // sql(text, params)
    throw new TypeError('sql: expected a tagged template or (text, params)');
  };
  sql.transaction = async (queries, opts = {}) => {
    if (typeof queries === 'function') queries = queries(sql);
    for (const q of queries) {
      if (!(q instanceof PgQuery)) throw new TypeError('sql.transaction: pass sql`...` queries, not awaited results');
      if (q._p) throw new Error('sql.transaction: a query was already run outside the transaction');
    }
    const iso = { ReadUncommitted: 'READ UNCOMMITTED', ReadCommitted: 'READ COMMITTED',
                  RepeatableRead: 'REPEATABLE READ', Serializable: 'SERIALIZABLE' }[opts.isolationLevel];
    const client = await pool.connect();
    let broken = null;
    try {
      await client.query('BEGIN' + (iso ? ' ISOLATION LEVEL ' + iso : '') + (opts.readOnly ? ' READ ONLY' : ''));
      const out = [];
      for (const q of queries) out.push(await q.runOn(client));
      await client.query('COMMIT');
      return out;
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch (e2) { broken = e2; }  // connection itself failed: discard it
      throw e;
    } finally {
      client.release(broken || undefined);
    }
  };
  return sql;
}

module.exports = { connect, driverFor };
