import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteItem, newItem } from '../src/core.js';

/** @param {any} o */
const t = o => ({ ...newItem(o.kind || 'task', o.id), ...o });
const items = [
  t({ id: 'long', kind: 'goal' }),
  t({ id: 'short', kind: 'goal', parent: 'long' }),
  t({ id: 'deep', parent: 'short' }),
  t({ id: 'direct', parent: 'long' }),
  t({ id: 'other' }),
];

test('keep mode deletes only the goal and makes its direct children standalone', () => {
  const r = deleteItem(items, 'long', 'keep');
  assert.deepEqual(r.remove, ['long']);
  assert.deepEqual(r.save.map(i => [i.id, i.parent]).sort(), [['direct', null], ['short', null]]);
});

test('all mode deletes the goal and everything beneath it', () => {
  const r = deleteItem(items, 'long', 'all');
  assert.deepEqual(r.remove.sort(), ['deep', 'direct', 'long', 'short']);
  assert.deepEqual(r.save, []);
});
