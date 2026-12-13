import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progress, newItem } from '../src/core.js';

/** @param {any} o */
const it = o => ({ ...newItem(o.kind || 'task', o.id), ...o });

test('progress is the share of finished one-off children; recurring tasks do not count', () => {
  const g = it({ id: 'g', kind: 'goal' });
  const items = [g,
    it({ id: 'a', parent: 'g', done: true }),
    it({ id: 'b', parent: 'g', kind: 'goal', done: true }),
    it({ id: 'c', parent: 'g' }),
    it({ id: 'd', parent: 'g' }),
    it({ id: 'r', parent: 'g', recur: { type: 'daily' } }),
    it({ id: 'x', parent: 'other', done: true }),
  ];
  assert.deepEqual(progress(g, items), { pct: 50, done: 2, total: 4, manual: false });
});

test('a manual override wins, and a goal with no children is 0%', () => {
  const g = it({ id: 'g', kind: 'goal', override: 70 });
  assert.deepEqual(progress(g, [g, it({ id: 'a', parent: 'g' })]), { pct: 70, done: 0, total: 1, manual: true });
  const e = it({ id: 'e', kind: 'goal' });
  assert.equal(progress(e, [e]).pct, 0);
});
