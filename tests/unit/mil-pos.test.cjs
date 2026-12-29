'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { milOpenPos } = require('../../mil-pos.js');

const line = { company: 'Orchard', product: 'Apple Juice', po_no: 'po-42', po_qty: 1000 };
const card = {
  client: 'Orchard', name: 'Apple Juice', group_name: 'Juice Cartons',
  ref: 'po-42', qty: 1000, deliveries: [],
};
const openPO = { g: 'Juice Cartons', company: 'Orchard', po: 'po-42', want: 1000 };
const firstJob = { ...card, qty: 400, deliveries: [{ cartons: 400 }] };
const secondJob = { ...card, qty: 600, deliveries: [{ cartons: 300 }] };

test('milOpenPos combines deliveries from two jobs on one PO', () => {
  assert.deepEqual(milOpenPos([firstJob, secondJob], [line]), [
    { ...openPO, got: 700, n: 2 },
  ]);
});

test('milOpenPos closes the PO after the final 300 cartons', () => {
  const completed = { ...secondJob, deliveries: [...secondJob.deliveries, { cartons: 300 }] };
  assert.deepEqual(milOpenPos([firstJob, completed], [line]), []);
});

test('milOpenPos counts identical full card quantities once without PO lines', () => {
  assert.deepEqual(milOpenPos([card, { ...card }], []), [
    { ...openPO, got: 0, n: 0 },
  ]);
});

test('milOpenPos matches product names across case and repeated spaces', () => {
  const variant = { ...line, product: 'APPLE   juice' };
  assert.deepEqual(milOpenPos([firstJob], [variant]), [
    { ...openPO, got: 400, n: 1 },
  ]);
});

test('milOpenPos excludes DC-numbered shade shipments from mixed jobs', () => {
  const mixed = {
    ...card, is_shade_card: true, job_type: 'repeat',
    deliveries: [{ notes: 'DC-123', cartons: 10 }, { cartons: 300 }],
  };
  assert.deepEqual(milOpenPos([mixed], [line]), [
    { ...openPO, got: 300, n: 1 },
  ]);
});
