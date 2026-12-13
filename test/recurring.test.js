import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDueToday, toggleToday, streak, newItem } from '../src/core.js';

/** @param {any} recur @param {string[]} [log] */
const rec = (recur, log = []) => ({ ...newItem('task', 'Habit'), recur, log });
const WED = new Date(2026, 11, 16, 8); // Wednesday

test('daily is always due; weekdays only on chosen days (Mon=1 … Sun=7)', () => {
  assert.equal(isDueToday(rec({ type: 'daily' }), WED), true);
  assert.equal(isDueToday(rec({ type: 'weekdays', days: [1, 3, 5] }), WED), true);
  assert.equal(isDueToday(rec({ type: 'weekdays', days: [2, 4] }), WED), false);
});

test('N times a week is due until the weekly target is met, and stays visible on a day it was done', () => {
  const t = rec({ type: 'times', times: 2 }, ['2026-12-14']);
  assert.equal(isDueToday(t, WED), true);
  const met = rec({ type: 'times', times: 2 }, ['2026-12-14', '2026-12-15']);
  assert.equal(isDueToday(met, WED), false);
  const metToday = rec({ type: 'times', times: 2 }, ['2026-12-14', '2026-12-16']);
  assert.equal(isDueToday(metToday, WED), true);
  const lastWeek = rec({ type: 'times', times: 2 }, ['2026-12-10', '2026-12-11']);
  assert.equal(isDueToday(lastWeek, WED), true, 'last week’s ticks do not count');
});

test('toggleToday ticks and unticks today without mutating, and drops ticks older than 400 days', () => {
  const t = rec({ type: 'daily' }, ['2025-01-01', '2026-12-15']);
  const on = toggleToday(t, WED);
  assert.deepEqual(on.log, ['2026-12-15', '2026-12-16']);
  assert.deepEqual(t.log, ['2025-01-01', '2026-12-15']);
  assert.deepEqual(toggleToday(on, WED).log, ['2026-12-15']);
});

test('daily streak counts back from today, or from yesterday if today is not ticked yet', () => {
  const t = rec({ type: 'daily' }, ['2026-12-13', '2026-12-14', '2026-12-15']);
  assert.equal(streak(t, WED), 3);
  assert.equal(streak(toggleToday(t, WED), WED), 4);
  assert.equal(streak(rec({ type: 'daily' }, ['2026-12-14']), WED), 0);
});

test('weekday streak skips days that are not scheduled', () => {
  // Mon/Wed/Fri: Fri 11, Mon 14, Wed 16 → 3; Tue 15 is not scheduled
  const t = rec({ type: 'weekdays', days: [1, 3, 5] }, ['2026-12-11', '2026-12-14', '2026-12-16']);
  assert.equal(streak(t, WED), 3);
});

test('N-times-a-week streak counts weeks that hit the target, current week only once met', () => {
  const t = rec({ type: 'times', times: 2 }, ['2026-11-30', '2026-12-02', '2026-12-07', '2026-12-09', '2026-12-14']);
  assert.equal(streak(t, WED), 2);
  assert.equal(streak(toggleToday(t, WED), WED), 3);
});
