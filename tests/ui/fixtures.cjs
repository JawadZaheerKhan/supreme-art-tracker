const { test: base, expect } = require('@playwright/test');
const { writeFile } = require('node:fs/promises');
const publicServer = require('./public-server.cjs');

const serverNow = '2026-04-01T00:00:00.000Z';
const activeSync = '/api/jobs?sync=1&after_id=0&limit=250';

const google = `
  window.google = { accounts: { id: {
    initialize(options) {
      if (options.client_id !== 'test-client') throw new Error('Missing synthetic Google client');
    },
    renderButton(container) {
      const button = document.createElement('button');
      button.textContent = 'Test Google sign-in';
      container.append(button);
    }
  } } };
`;

function responses(role, permissions, activeJobs) {
  if (!role) return { 'GET /api/auth/me': { status: 401, json: { error: 'Signed out' } } };
  const routes = {
    'GET /api/auth/me': { json: { user: { id: 1, role } } },
    'GET /api/auth/alive': { json: { ok: true } },
    'GET /api/qa-waiting/notices': { json: [] },
    'GET /api/role-permissions/effective': { json: permissions },
    'GET /api/user-names': { json: [] },
    'GET /api/person-codes': { json: [] },
    ['GET ' + activeSync]: {
      json: { mode: 'page', server_now: serverNow, archived: false, jobs: activeJobs, next_after_id: null },
    },
    'GET /api/stock-groups': { json: [] },
    'GET /api/product-checks': { json: [] },
    'GET /api/mil-open-pos': { json: [] },
    'GET /api/operators/machines?role=print': { json: [] },
    'GET /api/operators/roster': { json: [] },
    'GET /api/product-names': { json: { names: [], aliases: [] } },
    'GET /api/products': { json: [] },
    'GET /api/company-tolerances': { json: [] },
    'GET /api/live': { status: 204 },
  };
  if (role === 'operator') {
    routes['GET /api/jobs?since=' + encodeURIComponent(serverNow)] = {
      json: { mode: 'delta', server_now: serverNow, jobs: [], ids: activeJobs.map(job => job.id) },
    };
    return routes;
  }
  if (role === 'production_manager') {
    routes['GET /api/alarms'] = { json: { last: 0, items: [] } };
    routes['GET /api/alarms?after=0'] = routes['GET /api/alarms'];
  }
  return {
    ...routes,
    'GET /api/inventory': { json: [] },
    'GET /api/inventory/dropdown-hidden': { json: [] },
    'GET /api/jobs?archived=1&index=1': { json: { mode: 'index', jobs: [] } },
    'GET /api/jobs?sync=1&archived=1&after_id=0&limit=500': {
      json: { mode: 'page', server_now: serverNow, archived: true, jobs: [], next_after_id: null },
    },
    'GET /api/settings/off-days': { json: [] },
    'GET /api/design-tasks/designers': { json: { designers: [], pins_on: false } },
    'GET /api/design-tasks': { json: { tasks: [] } },
  };
}

const test = base.extend({
  origin: [publicServer, { scope: 'worker' }],
  app: async ({ page, context, origin }, use, info) => {
    const errors = [];
    const counts = {};
    const count = key => counts[key] || 0;
    let routes;
    context.on('weberror', event => errors.push(event.error().stack || event.error().message));
    await context.routeWebSocket('**/*', socket => {
      errors.push('Unexpected WebSocket: ' + socket.url());
      return socket.close();
    });
    context.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === origin && !url.pathname.startsWith('/api/') && !response.ok()) {
        errors.push(response.status() + ' ' + url.pathname);
      }
    });
    context.on('requestfailed', request => {
      if (request.url().startsWith(origin + '/') && request.resourceType() !== 'eventsource') {
        errors.push(request.url() + ' ' + request.failure().errorText);
      }
    });
    await context.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      const key = request.method() + ' ' + url.pathname + url.search;
      if (url.href === 'https://accounts.google.com/gsi/client') {
        return route.fulfill({ contentType: 'text/javascript', body: google });
      }
      if (url.origin === 'https://fonts.googleapis.com') {
        return route.fulfill({ contentType: 'text/css', body: '' });
      }
      if (url.origin !== origin) {
        errors.push('Blocked external request: ' + url.href);
        return route.abort();
      }
      if (key === 'GET /config.js') {
        return route.fulfill({ contentType: 'text/javascript', body: 'window.__SA_CONFIG__ = {googleClientId:"test-client"};' });
      }
      if (!url.pathname.startsWith('/api/')) return route.continue();
      counts[key] = count(key) + 1;
      if (routes[key]) return route.fulfill(routes[key]);
      errors.push('Unexpected API request: ' + key);
      return route.fulfill({ status: 500, json: { error: 'Unexpected request' } });
    });

    async function open(role, permissions, { waitForArchive = false, jobs = [], extraRoutes = {} } = {}) {
      routes = { ...responses(role, permissions, jobs), ...extraRoutes };
      const startup = ['/api/auth/me'];
      if (role) startup.push('/api/role-permissions/effective', activeSync, '/api/live');
      const ready = waitForArchive ? [...startup, '/api/jobs?archived=1&index=1'] : startup;
      await Promise.all([
        ...ready.map(path => page.waitForResponse(origin + path)),
        page.goto(origin),
      ]);
      await expect(page.locator('#loading-screen')).toBeHidden();
      for (const path of startup) {
        expect(count('GET ' + path), 'Startup GET ' + path).toBe(1);
      }
    }

    await use({ open, count, counts });
    console.log(info.title, counts);
    if (errors.length || info.status !== info.expectedStatus) {
      const path = info.outputPath('requests.json');
      await writeFile(path, JSON.stringify({ counts, errors }, null, 2));
      await info.attach('requests', { path, contentType: 'application/json' });
    }
    expect(errors).toEqual([]);
  },
});

module.exports = { test, expect };
