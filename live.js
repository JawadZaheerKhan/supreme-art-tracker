'use strict';
// Live updates and pre-computed reports (owner, 2026-12-14) - for a server that keeps running (the VPS).
//
// LIVE UPDATES: every successful save (any POST / PUT / PATCH / DELETE) tells every open page through
// GET /api/live (Server-Sent Events), and the page runs its usual changed-only refresh at once instead of
// waiting up to a minute - a Station tablet shows a job that just moved without anyone tapping.
//
// PRE-COMPUTED REPORTS: the reports registered with cachedGet() (Daily Production, Production, ...) read every
// job's card and log to answer for one day - ~0.1-0.4 s of server time on each open. Their answers are kept in
// memory until the next save, and the ones opened in the last 3 hours are worked out again in the background a
// few seconds after a save (and every minute while they cover today, since machine hours follow the clock), so
// opening one is instant. Their answers are the same for everyone allowed to open them (checked when written),
// so one copy serves all; the permission check still runs first on every request.
//
// On Vercel neither can work - each request may land on a different short-lived copy of the server - so there
// /api/live answers 204 (the page keeps its once-a-minute refresh) and reports run on every request as before.
const LONG_RUNNING = !process.env.VERCEL;

// POSTs that only read: they must not make every page refresh.
const READ_ONLY = [/^\/api\/auth\//, /^\/api\/operators\/verify$/, /^\/api\/operators\/manager-roster$/,
  /^\/api\/station\/line-clearance\/recent$/, /^\/api\/station\/job-card-context$/, /^\/api\/push\//,
  /^\/api\/person\//];   // a floor person's PIN sign-in

const HOT_MS = 3 * 60 * 60 * 1000;   // a report opened in the last 3 hours is kept worked out
const CLOCK_MS = 60 * 1000;          // a report covering today is at most a minute old
const MAX_HOT = 60;

module.exports = function live(app, { requireAuth, businessDateISO }) {
  let version = 0;                    // goes up on every save
  const clients = new Set();          // open /api/live streams
  const cache = new Map();            // url -> { body, v, at, clock }
  const hot = new Map();              // url -> { req, handler, asked }
  const inflight = new Map();         // url -> Promise

  // ── Saves ──
  app.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    res.on('finish', () => {
      if (res.statusCode < 400 && !READ_ONLY.some(r => r.test(req.path))) changed();
    });
    next();
  });
  let tellT = null, warmT = null, warmFirst = 0;
  function changed() {
    version++;
    if (!LONG_RUNNING) return;
    clearTimeout(tellT);                                   // a burst of saves = one message
    tellT = setTimeout(() => send('change', { v: version }), 200);
    if (!warmFirst) warmFirst = Date.now();                // reports: 3 s after the last save, 15 s at most
    clearTimeout(warmT);
    warmT = setTimeout(warm, Math.max(0, Math.min(3000, 15000 - (Date.now() - warmFirst))));
  }

  // ── Live stream ──
  function send(event, data) {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of clients) { try { c.write(msg); } catch (e) { clients.delete(c); } }
  }
  app.get('/api/live', requireAuth, (req, res) => {
    if (!LONG_RUNNING) return res.status(204).end();       // 204 = the browser stops asking
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',            // no-transform: the proxy must not hold it to compress
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 5000\nevent: hello\ndata: ${JSON.stringify({ v: version })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
  });
  if (LONG_RUNNING) {
    // A comment line every 25 s keeps idle connections open through the proxy.
    setInterval(() => { for (const c of clients) { try { c.write(': ping\n\n'); } catch (e) { clients.delete(c); } } }, 25000).unref();
    setInterval(warm, CLOCK_MS).unref();
  }

  // ── Reports ──
  // Covers today (or later) = its machine hours follow the clock.
  function coversToday(url) {
    const today = businessDateISO();
    return (url.match(/\d{4}-\d{2}-\d{2}/g) || []).some(d => d >= today);
  }
  function fresh(c) { return c.v === version && (!c.clock || Date.now() - c.at < CLOCK_MS); }
  // Runs a report handler without a browser on the other end and keeps its answer.
  function compute(key, handler, req) {
    if (inflight.has(key)) return inflight.get(key);
    const v = version, at = Date.now();
    const p = new Promise((resolve) => {
      const out = { status: 200, body: undefined, type: 'application/json; charset=utf-8' };
      const res = {
        statusCode: 200,
        status(c) { out.status = c; res.statusCode = c; return res; },
        set() { return res; }, setHeader() { return res; },
        type(t) { if (t) out.type = t; return res; },
        json(o) { out.body = JSON.stringify(o); resolve(out); return res; },
        send(b) { out.body = typeof b === 'string' ? b : JSON.stringify(b); resolve(out); return res; },
        end(b) { if (b != null) out.body = String(b); resolve(out); return res; },
      };
      Promise.resolve().then(() => handler(req, res)).then(() => resolve(out), (e) => {
        console.error('report', key, e);
        out.status = 500; out.body = JSON.stringify({ error: e.message }); resolve(out);
      });
    }).then(out => {
      if (out.status === 200 && out.body !== undefined) cache.set(key, { body: out.body, type: out.type, v, at, clock: coversToday(key) });
      return out;
    }).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }
  // What a report handler reads from its request (it never reads who is asking - see the top).
  function snapshot(req) {
    return { method: 'GET', params: { ...req.params }, query: { ...req.query }, originalUrl: req.originalUrl,
             url: req.url, path: req.path, headers: {}, user: req.user, get() { return undefined; } };
  }
  // app.get(path, ...checks, handler) with the handler's answer kept and worked out ahead.
  function cachedGet(path, ...handlers) {
    const handler = handlers.pop();
    app.get(path, ...handlers, async (req, res, next) => {
      if (!LONG_RUNNING) return handler(req, res, next);
      try {
        const key = req.originalUrl;
        const snap = snapshot(req);
        hot.delete(key); hot.set(key, { req: snap, handler, asked: Date.now() });   // newest last
        while (hot.size > MAX_HOT) { const k = hot.keys().next().value; hot.delete(k); cache.delete(k); }
        const c = cache.get(key);
        if (c && fresh(c)) { res.set('X-SA-Report', 'ready'); return res.type(c.type).send(c.body); }
        const out = await compute(key, handler, snap);
        if (out.body === undefined) return handler(req, res, next);   // answered some other way - run it for real
        res.set('X-SA-Report', 'worked-out');
        res.status(out.status).type(out.type).send(out.body);
      } catch (e) { next(e); }
    });
  }
  let warming = false;
  async function warm() {
    warmFirst = 0;
    if (warming) return;
    warming = true;
    try {
      const cutoff = Date.now() - HOT_MS;
      for (const [key, h] of [...hot]) {
        if (h.asked < cutoff) { hot.delete(key); cache.delete(key); continue; }
        const c = cache.get(key);
        if (c && fresh(c)) continue;
        await compute(key, h.handler, h.req);              // one at a time: the floor's saves come first
      }
    } catch (e) { console.error('report warm-up', e); }
    finally { warming = false; }
  }

  return { cachedGet, changed, enabled: LONG_RUNNING, stats: () => ({ clients: clients.size, reports: cache.size, hot: hot.size, version }) };
};
