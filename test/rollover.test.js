import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollover, newItem } from '../src/core.js';

// Monday 14 Dec 2026, 09:00 local
const MON = new Date(2026, 11, 14, 9);

test('an unfinished Today task from yesterday carries over to today with a count', () => {
  const t = { ...newItem('task', 'Call bank', { horizon: 'today' }, new Date(2026, 11, 13)), id: 't1' };
  const changed = rollover([t], MON);
  assert.equal(changed.length, 1);
  assert.equal(changed[0].pk, '2026-12-14');
  assert.equal(changed[0].carried, 1);
});

test('an unfinished goal past its horizon is flagged for review and keeps its period', () => {
  const g = { ...newItem('goal', 'Ship v1', { horizon: 'month' }, new Date(2026, 10, 20)), id: 'g1' };
  const [c] = rollover([g], MON);
  assert.equal(c.review, true);
  assert.equal(c.pk, '2026-11');
  assert.equal(c.carried, 0);
  assert.deepEqual(rollover([c], MON), [], 'already flagged goals are not changed again');
});

test('someday, finished and recurring items are never rolled over', () => {
  const old = new Date(2026, 0, 5);
  const someday = { ...newItem('task', 'Learn piano', { horizon: 'someday' }, old), id: 's' };
  const done = { ...newItem('task', 'Paid rent', { horizon: 'today' }, old), id: 'd', done: true };
  const rec = { ...newItem('task', 'Run', { horizon: 'today' }, old), id: 'r', recur: /** @type {const} */ ({ type: 'daily' }) };
  assert.deepEqual(rollover([someday, done, rec], MON), []);
});

test('weeks start on Monday: a This-week task set on Sunday rolls over on Monday, not before', () => {
  const sun = new Date(2026, 11, 13, 20);
  const t = { ...newItem('task', 'Plan trip', { horizon: 'week' }, new Date(2026, 11, 7)), id: 'w' };
  assert.equal(t.pk, '2026-12-07');
  assert.deepEqual(rollover([t], sun), []);
  assert.equal(rollover([t], MON)[0].pk, '2026-12-14');
});

test('the carried count adds every period missed while the app was closed', () => {
  const day = { ...newItem('task', 'Call bank', { horizon: 'today' }, new Date(2026, 11, 9)), id: 'd' };
  assert.equal(rollover([day], MON)[0].carried, 5);
  const wk = { ...newItem('task', 'Tidy desk', { horizon: 'week' }, new Date(2026, 10, 25)), id: 'w' };
  assert.equal(rollover([wk], MON)[0].carried, 3);
  const mo = { ...newItem('task', 'Taxes', { horizon: 'month' }, new Date(2026, 9, 3)), id: 'm' };
  assert.equal(rollover([mo], MON)[0].carried, 2);
});

test('a Today task dated on a Monday still counts days, not weeks', () => {
  const t = { ...newItem('task', 'Email Sam', { horizon: 'today' }, new Date(2026, 11, 7)), id: 'm' };
  assert.equal(rollover([t], MON)[0].carried, 7);
});
