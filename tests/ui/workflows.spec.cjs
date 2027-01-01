const { test, expect } = require('./fixtures.cjs');

function job(id) {
  return {
    id, name: 'Orchard Carton ' + id, client: 'Orchard', qty: 1000,
    issuance_status: 'issued', stage_index: 1,
    stages: Array.from({ length: 8 }, () => ({ status: 'pending' })),
    particulars: {}, deliveries: [],
  };
}

test('Jobs search from page two resets pagination when cleared', async ({ page, app }) => {
  const jobs = Array.from({ length: 26 }, (_, i) => job(101 + i));
  await app.open('production_manager', { job_tab_access: 'view' }, { jobs, waitForArchive: true });

  const pager = page.locator('#jobs-pager');
  const range = pager.locator('.ui-pager-count');
  const names = page.locator('#jobs-list .job-card .job-name:visible');
  const firstPage = jobs.slice(1).reverse().map(j => j.name);
  await expect(range).toBeVisible();
  await expect(range).toHaveText('1–25 of 26');
  await expect(names).toHaveText(firstPage);

  await pager.getByRole('button', { name: 'Next' }).click();
  await expect(range).toHaveText('26–26 of 26');
  await expect(names).toHaveText(['Orchard Carton 101']);

  const search = page.locator('#search-input');
  await search.fill('Orchard Carton 115');
  await expect(names).toHaveText(['Orchard Carton 115']);
  await expect(pager).toBeHidden();

  await search.clear();
  await expect(range).toBeVisible();
  await expect(range).toHaveText('1–25 of 26');
  await expect(names).toHaveText(firstPage);
});

async function expectDraft(ref, value) {
  await expect(ref).toBeVisible();
  await expect(ref).toBeEditable();
  await expect(ref).toHaveValue(value);
}

test('calculator rounds up, resets and preserves an unsaved new job', async ({ page, app }) => {
  await app.open('production_manager', { job_tab_access: 'view', job_btn_new_job: 'yes' });
  await page.locator('#jobs-new-btn').click();
  const ref = page.locator('#f-ref');
  await ref.fill('PO-CALC-DRAFT-731');
  await page.locator('#calc-launcher').click();

  const calc = page.locator('#calc-popover');
  const button = name => calc.getByRole('button', { name, exact: true });
  await button('Job (PO)').click();
  const po = calc.locator('#jc-po');
  const tolerance = calc.locator('#jc-tol');
  const ups = calc.locator('#jc-ups');
  const output = calc.locator('#jc-out');
  await po.fill('1001');
  await tolerance.fill('0');
  await ups.fill('4');
  await expect(output).toBeVisible();
  await expect(output).toContainText(/Sheets needed:\s*251\b/);
  await expect(output).toContainText(/Printed UC Qty:\s*1,004 pcs/);

  await button('Reset').click();
  await expect(po).toHaveValue('');
  await expect(ups).toHaveValue('');
  await expect(tolerance).toHaveValue('0');
  await expect(output).toHaveText('Enter PO Qty + Ups to see the result.');
  await button('Paper').click();
  await expect(calc.locator('#calc-paper-type')).toBeVisible();
  await button('Job Data').click();
  await expect(calc.locator('#jd-search')).toBeVisible();
  await calc.getByTitle('Close', { exact: true }).click();
  await expect(calc).toBeHidden();
  await expectDraft(ref, 'PO-CALC-DRAFT-731');
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 820, height: 1180 }]) {
  test.describe(viewport.width + ' × ' + viewport.height, () => {
    test.use({ viewport });

    test('Process to CTP preserves the draft on Escape and Cancel, then submits once', async ({ page, app }) => {
      const item = { ...job(201), issuance_status: 'new', job_type: 'repeat', stage_index: 0 };
      const processKey = 'POST /api/jobs/' + item.id + '/process-to-ctp';
      await app.open('production_manager', {
        job_tab_access: 'view', job_btn_edit: 'yes', job_btn_stage_moves: 'yes',
      }, {
        jobs: [item],
        extraRoutes: {
          'GET /api/operators': { json: [] },
          'GET /api/dies': { json: { dies: [], links: [] } },
          'GET /api/plates/job/201/set': { contentType: 'application/json', body: 'null' },
          'GET /api/plates/product/orchard%20carton%20201': { json: { plates: [], events: [], usage: [] } },
          'GET /api/jobs/201/log': { json: { id: item.id, log: [] } },
          'GET /api/jobs/201/qa-starts': { json: [] },
          [processKey]: { json: { ...item, issuance_status: 'ctp' } },
        },
      });

      await page.locator('#jobs-mode [data-view="new"]').click();
      const tile = page.locator('#jobs-list #cv-tile-201');
      await tile.getByRole('button', { name: 'Edit / View', exact: true }).click();
      const ref = page.locator('#f-ref');
      await ref.fill('PO-CTP-DRAFT-201');
      const dialog = page.locator('#dialog-root #dlg-overlay');
      const confirm = dialog.getByRole('button', { name: 'Process to CTP', exact: true });
      async function openConfirmation() {
        await page.locator('#jc-process-btn').click();
        await expect(confirm).toBeVisible();
      }

      for (const action of ['Escape', 'Cancel']) {
        await test.step(action, async () => {
          await openConfirmation();
          if (action === 'Escape') await page.keyboard.press('Escape');
          else await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
          await expect(dialog).toBeHidden();
          await expectDraft(ref, 'PO-CTP-DRAFT-201');
          expect(app.count(processKey)).toBe(0);
        });
      }

      await openConfirmation();
      await confirm.click();
      await expect(dialog).toBeHidden();
      await expect(ref).toBeHidden();
      await expect(page.locator('#modal-root')).toBeEmpty();
      await page.locator('#jobs-mode [data-view="ctp"]').click();
      await expect(tile.locator('.job-name')).toHaveText(item.name);
      await expect(tile.locator('.badge-ctp')).toBeVisible();
      expect(app.count(processKey)).toBe(1);
    });
  });
}
