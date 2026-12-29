'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sizeFamily, plan } = require('../../plate-sets-by-size.js');

test('sizeFamily recognizes reversed dimensions with either × or x', () => {
  assert.equal(sizeFamily({ name: 'Plate A 745 × 605' }), '605x745');
  assert.equal(sizeFamily({ name: 'Plate B 605 x 745' }), '605x745');
});

const sizes = [
  { id: 1, name: 'Plate A 745 × 605' },
  { id: 2, name: 'Plate C 1030 x 790' },
];
const uses = [
  { key: 'juice', size_id: 1, job_id: 12, created_at: '2026-04-20T00:00:00.000Z', plate_names: 'Black' },
  { key: 'juice', size_id: 2, job_id: 11, created_at: '2026-04-10T00:00:00.000Z', plate_names: 'Cyan' },
];

test('plan creates one set per used size in chronological order', () => {
  assert.deepEqual(plan({ uses, plates: [], sizes }), {
    plates: [],
    sets: [
      { key: 'juice', set_no: 1, size_id: 2, job_id: 11, at: '2026-04-10T00:00:00.000Z', plate_names: ['Cyan'] },
      { key: 'juice', set_no: 2, size_id: 1, job_id: 12, at: '2026-04-20T00:00:00.000Z', plate_names: ['Black'] },
    ],
  });
});

test('plan leaves a deliberately destroyed size absent', () => {
  const plates = [{
    id: 31, product_key: 'juice', set_no: 1, size_id: 2,
    status: 'scrapped', scrap_reason: 'destroyed',
  }];
  assert.deepEqual(plan({ uses, plates, sizes }), {
    plates: [],
    sets: [
      { key: 'juice', set_no: 2, size_id: 1, job_id: 12, at: '2026-04-20T00:00:00.000Z', plate_names: ['Black'] },
    ],
  });
});
