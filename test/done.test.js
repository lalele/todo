import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doneByWeek, newItem } from '../src/core.js';

/** @param {any} o */
const t = o => ({ ...newItem('task', o.id), ...o });
const at = (/** @type {number} */ d, h = 12) => new Date(2026, 11, d, h).getTime();

test('finished items are grouped under their Monday, newest week and newest item first', () => {
  const items = [
    t({ id: 'sun', done: true, doneAt: at(13, 23) }),  // Sun 13 → week of Mon 7
    t({ id: 'mon', done: true, doneAt: at(14, 0) }),   // Mon 14 → week of Mon 14
    t({ id: 'wed', done: true, doneAt: at(16) }),
    t({ id: 'tue8', done: true, doneAt: at(8) }),
    t({ id: 'open' }),
  ];
  assert.deepEqual(doneByWeek(items).map(w => [w.week, w.items.map(i => i.id)]), [
    ['2026-12-14', ['wed', 'mon']],
    ['2026-12-07', ['sun', 'tue8']],
  ]);
});
