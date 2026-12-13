// Pure rules for the goals & tasks app. No DOM, no storage.

/** @typedef {'today'|'week'|'month'|'year'|'someday'} Horizon */
/** @typedef {{type:'daily'} | {type:'weekdays', days:number[]} | {type:'times', times:number}} Recur */
/**
 * @typedef {Object} Item
 * @property {string} id
 * @property {'goal'|'task'} kind
 * @property {string} title
 * @property {string|null} parent
 * @property {Horizon} horizon
 * @property {string} pk        period key the horizon was last set for
 * @property {string|null} due  YYYY-MM-DD
 * @property {boolean} star
 * @property {string} notes
 * @property {boolean} done
 * @property {number|null} doneAt
 * @property {number} created
 * @property {number} carried
 * @property {boolean} review
 * @property {number|null} override  manual progress 0-100
 * @property {Recur|null} recur
 * @property {string[]} log     YYYY-MM-DD dates a recurring task was done
 */

/** @type {[Horizon, string][]} */
export const HORIZONS = [
  ['today', 'Today'], ['week', 'This week'], ['month', 'This month'],
  ['year', 'This year'], ['someday', 'Someday'],
];

const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
/** Local calendar date as YYYY-MM-DD. @param {Date} d */
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** @param {Date} d @param {number} n */
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Monday of d's week, at midnight. @param {Date} d */
export const monday = d => addDays(d, -((d.getDay() + 6) % 7));

/** Key of the period an item with horizon h belongs to on date d. @param {Horizon} h @param {Date} d */
export function periodKey(h, d) {
  if (h === 'today') return ymd(d);
  if (h === 'week') return ymd(monday(d));
  if (h === 'month') return ymd(d).slice(0, 7);
  if (h === 'year') return String(d.getFullYear());
  return '';
}

let seq = 0;
/**
 * @param {'goal'|'task'} kind @param {string} title
 * @param {{horizon?:Horizon, parent?:string|null, due?:string|null}} [o]
 * @param {Date} [now]
 * @returns {Item}
 */
export function newItem(kind, title, o = {}, now = new Date()) {
  const horizon = o.horizon || (kind === 'task' ? 'today' : 'month');
  return {
    id: 'i' + now.getTime().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6),
    kind, title, parent: o.parent ?? null, horizon, pk: periodKey(horizon, now),
    due: o.due ?? null, star: false, notes: '', done: false, doneAt: null,
    created: now.getTime() + seq / 1000, carried: 0, review: false, override: null, recur: null, log: [],
  };
}

/** Whole periods between two period keys of horizon h (at least 1). @param {Horizon} h @param {string} a @param {string} b */
function periodsBetween(h, a, b) {
  const [ay, am = 1, ad = 1] = a.split('-').map(Number), [by, bm = 1, bd = 1] = b.split('-').map(Number);
  const days = Math.round((new Date(by, bm - 1, bd).getTime() - new Date(ay, am - 1, ad).getTime()) / 864e5);
  const n = h === 'today' ? days : h === 'week' ? days / 7 : h === 'month' ? (by - ay) * 12 + (bm - am) : by - ay;
  return Math.max(1, Math.round(n) || 1);
}

/**
 * Items whose period has passed. Returns updated copies of only the items that changed.
 * @param {Item[]} items @param {Date} now @returns {Item[]}
 */
export function rollover(items, now) {
  /** @type {Item[]} */
  const out = [];
  for (const o of items) {
    if (o.done || o.recur || o.horizon === 'someday') continue;
    const cur = periodKey(o.horizon, now);
    if (!(o.pk < cur)) continue;
    if (o.kind === 'task') out.push({ ...o, pk: cur, carried: (o.carried || 0) + periodsBetween(o.horizon, o.pk, cur) });
    else if (!o.review) out.push({ ...o, review: true });
  }
  return out;
}

/**
 * @param {Item} goal @param {Item[]} items
 * @returns {{pct:number, done:number, total:number, manual:boolean}}
 */
export function progress(goal, items) {
  const kids = items.filter(i => i.parent === goal.id && !i.recur);
  const done = kids.filter(i => i.done).length;
  const manual = goal.override != null;
  const pct = manual ? /** @type {number} */ (goal.override) : kids.length ? Math.round((100 * done) / kids.length) : 0;
  return { pct, done, total: kids.length, manual };
}

/** ISO weekday, Mon=1 … Sun=7. @param {Date} d */
export const weekday = d => ((d.getDay() + 6) % 7) + 1;

/** Times a recurring task was ticked in d's Monday-start week. @param {Item} t @param {Date} d */
export function weekCount(t, d) {
  const from = ymd(monday(d)), to = ymd(addDays(monday(d), 6));
  return (t.log || []).filter(x => x >= from && x <= to).length;
}

/** @param {Item} t @param {Date} d */
export function isDueToday(t, d) {
  const r = t.recur;
  if (!r) return false;
  if (r.type === 'daily') return true;
  if (r.type === 'weekdays') return r.days.includes(weekday(d));
  return weekCount(t, d) < r.times || (t.log || []).includes(ymd(d));
}

/** @param {Item} t @param {Date} d @returns {Item} */
export function toggleToday(t, d) {
  const day = ymd(d), cut = ymd(addDays(d, -400));
  const log = (t.log || []).filter(x => x >= cut);
  return { ...t, log: log.includes(day) ? log.filter(x => x !== day) : [...log, day] };
}

/** @param {Item} t @param {Date} d */
export function streak(t, d) {
  const r = t.recur;
  if (!r) return 0;
  let n = 0;
  if (r.type === 'times') {
    let w = monday(d);
    if (weekCount(t, w) < r.times) w = addDays(w, -7);
    while (n < 520 && weekCount(t, w) >= r.times) { n++; w = addDays(w, -7); }
    return n;
  }
  const log = new Set(t.log || []);
  let day = log.has(ymd(d)) ? d : addDays(d, -1);
  for (let i = 0; i < 800; i++, day = addDays(day, -1)) {
    if (r.type === 'weekdays' && !r.days.includes(weekday(day))) continue;
    if (!log.has(ymd(day))) break;
    n++;
  }
  return n;
}

/** Starred first, then oldest first. @param {Item} a @param {Item} b */
export const byPriority = (a, b) => Number(b.star) - Number(a.star) || a.created - b.created;

/** @param {Item[]} items @param {Date} now @returns {{today:Item[], week:Item[]}} */
export function focusLists(items, now) {
  const day = ymd(now);
  const open = items.filter(i => i.kind === 'task' && !i.done);
  const dueNow = (/** @type {Item} */ i) => !!i.due && i.due <= day;
  const today = open.filter(i => (i.recur ? isDueToday(i, now) : i.horizon === 'today' || dueNow(i)));
  const week = open.filter(i => !i.recur && i.horizon === 'week' && !dueNow(i));
  return { today: today.sort(byPriority), week: week.sort(byPriority) };
}

/**
 * @param {Item[]} items @param {string} id @param {'keep'|'all'} mode
 * @returns {{remove:string[], save:Item[]}}
 */
export function deleteItem(items, id, mode) {
  const kids = (/** @type {string} */ p) => items.filter(i => i.parent === p);
  if (mode === 'keep') return { remove: [id], save: kids(id).map(k => ({ ...k, parent: null })) };
  const remove = [id];
  for (let i = 0; i < remove.length; i++) for (const k of kids(remove[i])) remove.push(k.id);
  return { remove, save: [] };
}

/** @param {Item[]} items @returns {{goals:Item[], tasks:Item[]}} */
export function reviewLists(items) {
  const open = items.filter(i => !i.done);
  return {
    goals: open.filter(i => i.kind === 'goal' && i.review).sort(byPriority),
    tasks: open.filter(i => i.kind === 'task' && !i.recur && (i.carried || 0) >= 2)
      .sort((a, b) => b.carried - a.carried),
  };
}

/** @param {Item[]} items @returns {{week:string, items:Item[]}[]} */
export function doneByWeek(items) {
  /** @type {Map<string, Item[]>} */
  const weeks = new Map();
  const done = items.filter(i => i.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  for (const i of done) {
    const w = ymd(monday(new Date(i.doneAt || 0)));
    weeks.set(w, [...(weeks.get(w) || []), i]);
  }
  return [...weeks].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([week, items]) => ({ week, items }));
}
