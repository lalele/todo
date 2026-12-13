import { test } from 'node:test';
import assert from 'node:assert/strict';
import { focusLists, newItem } from '../src/core.js';

const NOW = new Date(2026, 11, 16, 8); // Wed 16 Dec
/** @param {any} o */
const t = o => ({ ...newItem(o.kind || 'task', o.id, {}, new Date(2026, 11, 1)), ...o });
const ids = (/** @type {any[]} */ l) => l.map(x => x.id);

test('Today holds Today tasks, anything due today or overdue, and recurring tasks due today; starred first', () => {
  const items = [
    t({ id: 'plain', horizon: 'today', created: 1 }),
    t({ id: 'starred', horizon: 'today', star: true, created: 2 }),
    t({ id: 'overdue', horizon: 'month', due: '2026-12-10', created: 3 }),
    t({ id: 'habit', horizon: 'today', recur: { type: 'daily' }, created: 4 }),
    t({ id: 'notDueHabit', recur: { type: 'weekdays', days: [1] }, created: 5 }),
    t({ id: 'finished', horizon: 'today', done: true, created: 6 }),
    t({ id: 'aGoal', kind: 'goal', horizon: 'today', created: 7 }),
    t({ id: 'wk', horizon: 'week', created: 8 }),
    t({ id: 'wkDueToday', horizon: 'week', due: '2026-12-16', created: 9 }),
    t({ id: 'later', horizon: 'month', due: '2026-12-20', created: 10 }),
  ];
  const { today, week } = focusLists(items, NOW);
  assert.deepEqual(ids(today), ['starred', 'plain', 'overdue', 'habit', 'wkDueToday']);
  assert.deepEqual(ids(week), ['wk']);
});
