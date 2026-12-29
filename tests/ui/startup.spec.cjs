const { test, expect } = require('./fixtures.cjs');

test('signed out sees the Google sign-in button', async ({ page, app }) => {
  await app.open();
  await expect(page.locator('#login-screen')).toBeVisible();
  await expect(page.locator('#google-signin-btn').getByRole('button', { name: 'Test Google sign-in' })).toBeVisible();
});

test('operator starts at the station PIN without inventory', async ({ page, app }) => {
  await app.open('operator', { station_access: 'view' });
  await expect(page.locator('#station-root .station-pin')).toBeVisible();
  expect(app.count('GET /api/inventory')).toBe(0);
});

async function openJobs(page, app, permissions) {
  await app.open('production_manager', { job_tab_access: 'view', ...permissions }, { waitForArchive: true });
  await expect(page.locator('#jobs-mode')).toBeVisible();
  await expect(page.locator('#search-input')).toBeEditable();
}

test('staff with access can open Design Tasks from Jobs', async ({ page, app }) => {
  await openJobs(page, app, { design_tasks_tab_access: 'view' });
  const button = page.locator('#mode-design-tasks-btn');
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator('#design-tasks-mode').getByText(/No designers yet/)).toBeVisible();
  expect(app.count('GET /api/design-tasks/designers')).toBeGreaterThan(0);
  expect(app.count('GET /api/design-tasks')).toBeGreaterThan(0);
});

test('staff without access neither see nor load Design Tasks', async ({ page, app }) => {
  await openJobs(page, app);
  await expect(page.locator('#mode-design-tasks-btn')).toBeHidden();
  expect(Object.keys(app.counts).filter(key => key.includes('/api/design-tasks'))).toEqual([]);
});
