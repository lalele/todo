import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewLists, newItem } from '../src/core.js';

/** @param {any} o */
const t = o => ({ ...newItem(o.kind || 'task', o.id), ...o });

test('review lists goals flagged for review and tasks carried over twice or more, most-carried first', () => {
  const items = [
    t({ id: 'g1', kind: 'goal', review: true }),
    t({ id: 'g2', kind: 'goal' }),
    t({ id: 'gDone', kind: 'goal', review: true, done: true }),
    t({ id: 'once', carried: 1 }),
    t({ id: 'twice', carried: 2 }),
    t({ id: 'five', carried: 5 }),
    t({ id: 'doneCarried', carried: 4, done: true }),
  ];
  const r = reviewLists(items);
  assert.deepEqual(r.goals.map(i => i.id), ['g1']);
  assert.deepEqual(r.tasks.map(i => i.id), ['five', 'twice']);
});
