// Page wiring: storage, rendering and events. All rules live in core.js.
import {
  HORIZONS, ymd, monday, periodKey, newItem, rollover, progress,
  toggleToday, streak, weekCount, focusLists, deleteItem, reviewLists, doneByWeek, byPriority,
} from './core.js';

/** @typedef {import('./core.js').Item} Item */
/** @typedef {import('./core.js').Horizon} Horizon */

/** @param {string} s @returns {any} */
const $ = s => document.querySelector(s);
/** @param {unknown} s */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
/** @type {Record<string, string>} */
const HL = new Proxy(Object.fromEntries(HORIZONS), { get: (t, k) => t[/** @type {string} */ (k)] || 'Someday' });
/** @template T @param {T} o @returns {T} */
const clone = o => JSON.parse(JSON.stringify(o));
const LOCAL_KEY = 'goals-tasks-v1';

/** @type {Map<string, Item>} */
let items = new Map();
let ready = false;
/** @type {'db'|'local'|''} */
let mode = '';
/** @type {any} */ let col = null;
/** @type {any} */ let sample = null;
/** @type {Set<string>} */ const closed = new Set();
/** @type {Record<string, Promise<void>>} */ const chains = {};

const all = () => [...items.values()];
const kidsOf = (/** @type {string} */ id) => all().filter(i => i.parent === id);
const openGoals = () => all().filter(i => i.kind === 'goal' && !i.done);
/** No parent, or its parent is finished or deleted: shown at the top level. @param {Item} i */
const isTop = i => { const p = i.parent ? items.get(i.parent) : null; return !p || p.done; };
const kindLabel = (/** @type {Item} */ i) => i.kind === 'task' ? 'Task' : i.parent ? 'Short goal' : 'Long goal';

// ---------- storage ----------
function persistLocal() {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(all())); } catch { toast('Could not save in this browser'); }
}
/** @param {any} e */
function dbErr(e) {
  const code = e && e.code;
  toast(code === 'quota_exceeded' ? 'Storage is full: delete some finished items to add more'
    : code === 'invalid_argument' || code === 'not_granted' ? 'You can’t save changes in this view'
    : 'A change didn’t save. Check your connection.');
}
/** Store an item without re-rendering. @param {Item} it */
function put(it) {
  items.set(it.id, it);
  if (mode === 'local') return;
  const data = clone(it);
  chains[it.id] = (chains[it.id] || Promise.resolve()).then(() => col.doc(it.id).set(data)).catch(dbErr);
}
/** @param {string} id */
function drop(id) {
  items.delete(id);
  if (mode === 'local') return;
  chains[id] = (chains[id] || Promise.resolve()).then(() => col.doc(id).delete()).catch(dbErr);
}
/** @param {Item[]} list @param {string[]} [removeIds] */
function commit(list, removeIds = []) {
  list.forEach(put);
  removeIds.forEach(drop);
  if (mode === 'local') persistLocal();
  render();
}

function runRollover() {
  const changed = rollover(all(), new Date());
  if (changed.length) commit(changed); else render();
}

/** @param {string} text @param {string} [cls] */
function setSync(text, cls = '') { const s = $('#sync'); s.textContent = text; s.className = 'sync ' + cls; }

function goLocal() {
  mode = 'local';
  try { items = new Map((JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]')).map((/** @type {Item} */ i) => [i.id, i])); } catch { items = new Map(); }
  ready = true;
  setSync('Saved in this browser only', 'warn');
  enableQuick();
  runRollover();
}

async function start() {
  const c = /** @type {any} */ (window).claude;
  if (!c || !c.use) { goLocal(); return; }
  c.use('sample').then((/** @type {any} */ s) => { sample = s; if (ready) render(); }).catch(() => {});
  const timer = setTimeout(() => setSync('Can’t reach your saved goals yet, still trying', 'warn'), 10000);
  let db = null, uid = null;
  try {
    const [d, user] = await Promise.all([c.use('db'), c.use('user')]);
    db = d; uid = user ? await user.id() : null;
  } catch { /* fall through */ }
  if (!db || !uid) { clearTimeout(timer); goLocal(); return; }
  mode = 'db';
  col = db.collection('data/users/' + uid);
  let rolled = false;
  col.onSnapshot((/** @type {any} */ snap) => {
    items = new Map(snap.docs.map((/** @type {any} */ d) => [d.id, { ...clone(d.data()), id: d.id }]));
    if (!ready) { ready = true; enableQuick(); }
    if (!snap.metadata.fromCache) {
      clearTimeout(timer);
      setSync('Synced', '');
      if (!rolled) { rolled = true; runRollover(); return; }
    }
    render();
  }, (/** @type {any} */ e) => {
    clearTimeout(timer);
    setSync('Sync stopped (' + (e && e.code) + '). Reload the page later.', 'warn');
    if (!ready) $('#hero').innerHTML = '<span class="muted">Couldn’t load your saved goals. Reload the page to try again.</span>';
  });
}

// Check for a new day or week while the page stays open.
let lastDay = ymd(new Date());
function dayCheck() {
  const d = ymd(new Date());
  if (d !== lastDay) { lastDay = d; if (ready) runRollover(); }
}
setInterval(dayCheck, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) dayCheck(); });

// ---------- rendering ----------
/** @param {Date} d */
const fmt = d => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
/** @param {string} s */
const fromYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

/** @param {string|null} due */
function dueChip(due) {
  if (!due) return '';
  const diff = Math.round((fromYmd(due).getTime() - fromYmd(ymd(new Date())).getTime()) / 864e5);
  const label = fmt(fromYmd(due));
  if (diff < 0) return `<span class="chip over">Overdue · ${esc(label)}</span>`;
  if (diff === 0) return `<span class="chip over">Due today</span>`;
  if (diff <= 3) return `<span class="chip soon">Due in ${diff} day${diff > 1 ? 's' : ''}</span>`;
  return `<span class="chip">Due ${esc(label)}</span>`;
}
/** @param {Item} t */
function recurText(t) {
  const r = t.recur, now = new Date();
  if (!r) return '';
  const s = streak(t, now);
  if (r.type === 'times') return `${weekCount(t, now)}/${r.times} this week · ${s} week streak`;
  return `${r.type === 'daily' ? 'Daily' : 'Repeats'} · ${s} day streak`;
}
/** @param {Item} t @param {{showGoal?:boolean}} [o] */
function row(t, { showGoal = true } = {}) {
  const done = t.recur ? (t.log || []).includes(ymd(new Date())) : t.done;
  const g = t.parent ? items.get(t.parent) : null;
  const meta = [
    t.star ? '<span class="chip star">★ Priority</span>' : '',
    showGoal && g ? `<span class="chip">${esc(g.title)}</span>` : '',
    t.recur ? `<span class="chip">${esc(recurText(t))}</span>` : '',
    dueChip(t.due),
    t.carried > 0 ? `<span class="chip carry">Carried over ×${t.carried}</span>` : '',
  ].join('');
  return `<li class="row${done ? ' is-done' : ''}"><button class="check" data-act="toggle" data-id="${esc(t.id)}" aria-pressed="${!!done}" aria-label="Done: ${esc(t.title)}"></button><button class="title" data-act="edit" data-id="${esc(t.id)}">${esc(t.title)}</button><div class="meta">${meta}</div></li>`;
}
/** @param {number} p */
const bar = p => { const q = Math.max(0, Math.min(100, Math.round(Number(p)) || 0)); return `<div class="pr"><div class="bar"><i style="width:${q}%"></i></div><span class="pct">${q}%</span></div>`; };

function renderFocus() {
  const now = new Date();
  const day = ymd(now);
  if (!ready) return;
  const { today, week } = focusLists(all(), now);
  const ticked = all().filter(i => i.kind === 'task' && i.recur && (i.log || []).includes(day));
  const doneToday = all().filter(i => i.kind === 'task' && !i.recur && i.done && i.doneAt && ymd(new Date(i.doneAt)) === day).length + ticked.length;
  const left = today.filter(i => !(i.recur && (i.log || []).includes(day))).length;
  $('#hero').innerHTML = `<span class="slab">${left}</span><b>left today</b><span class="muted">${doneToday} done · ${esc(now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }))}</span>`;
  const rv = reviewLists(all()).goals.length;
  $('#f-banner').innerHTML = rv ? `<div class="banner"><span>${rv} goal${rv > 1 ? 's' : ''} passed ${rv > 1 ? 'their' : 'its'} horizon and need${rv > 1 ? '' : 's'} a decision</span><a href="#review">Open review →</a></div>` : '';
  const empty = !all().length
    ? `<div class="empty">Nothing here yet. Add a task above, or <button class="btn sm y" data-act="new-goal">Create your first long goal</button></div>`
    : '';
  $('#f-lists').innerHTML = empty || `
    <h3>Today</h3>${today.length ? `<ul class="list">${today.map(t => row(t)).join('')}</ul>` : '<p class="muted">Nothing left for today.</p>'}
    <h3>This week</h3>${week.length ? `<ul class="list">${week.map(t => row(t)).join('')}</ul>` : '<p class="muted">Nothing else planned this week.</p>'}`;
  const longs = openGoals().filter(isTop).sort(byPriority);
  $('#f-goals').innerHTML = `<h3>Goals</h3>` + (longs.length ? longs.map(g => {
    const subs = openGoals().filter(s => s.parent === g.id).sort(byPriority);
    return `<div class="g"><button class="title" data-act="edit" data-id="${esc(g.id)}">${esc(g.title)}</button> ${g.review ? '<span class="chip rev">Needs review</span>' : ''}
      ${bar(progress(g, all()).pct)}
      ${subs.map(s => `<div class="sub"><button class="title" data-act="edit" data-id="${esc(s.id)}">${esc(s.title)}</button>${bar(progress(s, all()).pct)}</div>`).join('')}</div>`;
  }).join('') : `<p class="muted">No goals yet.</p><button class="btn y" data-act="new-goal">New long goal</button>`);
  fillQuickGoals();
}

function fillQuickGoals() {
  const sel = $('#q-g');
  if (document.activeElement === sel) return;
  const v = sel.value;
  sel.innerHTML = '<option value="">No goal</option>' + goalOptions();
  sel.value = items.has(v) ? v : '';
}
/** Options for picking a goal: long goals with their short goals indented. @param {string} [exclude] */
function goalOptions(exclude) {
  return openGoals().filter(g => isTop(g) && g.id !== exclude).sort(byPriority).map(g =>
    `<option value="${esc(g.id)}">${esc(g.title)}</option>` +
    openGoals().filter(s => s.parent === g.id && s.id !== exclude).sort(byPriority).map(s => `<option value="${esc(s.id)}">— ${esc(s.title)}</option>`).join('')
  ).join('');
}

/** @param {Item} g @param {number} depth @returns {string} */
function goalBlock(g, depth) {
  const ks = kidsOf(g.id);
  const subs = ks.filter(k => k.kind === 'goal' && !k.done).sort(byPriority);
  const tasks = ks.filter(k => k.kind === 'task' && !k.done).sort(byPriority);
  const nDone = ks.filter(k => k.done).length;
  const p = progress(g, all());
  const id = esc(g.id);
  return `<details class="goal d${depth}" data-id="${id}" ${closed.has(g.id) ? '' : 'open'}>
    <summary><span class="gt">${esc(g.title)}</span>
      <span class="meta" style="grid-column:auto"><span class="chip">${esc(HL[g.horizon])}</span>${g.star ? '<span class="chip star">★ Priority</span>' : ''}${dueChip(g.due)}${g.review ? '<span class="chip rev">Needs review</span>' : ''}${p.manual ? '<span class="chip">Set by hand</span>' : `<span class="chip">${p.done}/${p.total} done</span>`}</span>
      ${bar(p.pct)}</summary>
    <div class="gbody">
      ${g.notes ? `<p class="notes">${esc(g.notes)}</p>` : ''}
      <div class="acts">
        ${depth === 0 && !g.parent ? `<button class="btn sm" data-act="add-short" data-id="${id}">+ Short goal</button>` : ''}
        <button class="btn sm" data-act="add-task" data-id="${id}">+ Task</button>
        ${depth === 0 && !g.parent && sample ? `<button class="btn sm y" data-act="breakdown" data-id="${id}">Break this down</button>` : ''}
        <button class="btn sm" data-act="edit" data-id="${id}">Edit</button>
        <button class="btn sm" data-act="complete" data-id="${id}">Mark done</button>
      </div>
      ${subs.map(s => goalBlock(s, 1)).join('')}
      ${tasks.length ? `<ul class="list">${tasks.map(t => row(t, { showGoal: false })).join('')}</ul>` : ''}
      ${nDone ? `<p class="muted">${nDone} finished · see Done</p>` : ''}
    </div></details>`;
}

function renderPlan() {
  const longs = openGoals().filter(isTop).sort(byPriority);
  const loose = all().filter(i => i.kind === 'task' && isTop(i) && !i.done);
  const groups = [
    ...HORIZONS.map(([h, label]) => [label, loose.filter(t => !t.recur && t.horizon === h)]),
    ['Repeating', loose.filter(t => t.recur)],
  ].filter(([, l]) => l.length);
  $('#v-plan').innerHTML = `<h2>Plan</h2>
    <div class="bar-actions"><button class="btn pri" data-act="new-goal">New long goal</button><button class="btn" data-act="new-task">New task</button><button class="btn" data-act="export">Export</button></div>
    ${longs.length ? longs.map(g => goalBlock(g, 0)).join('') : '<div class="empty">No long goals yet. Start with something you want to reach this year.</div>'}
    ${groups.length ? `<h3>Tasks without an open goal</h3>` + groups.map(([label, l]) =>
      `<h3 class="muted" style="font-size:15px">${esc(label)}</h3><ul class="list">${(/** @type {Item[]} */ (l)).sort(byPriority).map(t => row(t)).join('')}</ul>`).join('') : ''}`;
}

function renderReview() {
  const { goals, tasks } = reviewLists(all());
  const now = new Date();
  const wk = ymd(monday(now));
  const doneWeek = all().filter(i => i.done && i.doneAt && ymd(monday(new Date(i.doneAt))) === wk);
  const hopts = HORIZONS.map(([h, l]) => `<option value="${h}">${esc(l)}</option>`).join('');
  $('#v-review').innerHTML = `<h2>Weekly review</h2>
    <div class="stats"><div class="stat"><b>${doneWeek.filter(i => i.kind === 'task').length}</b>tasks done this week</div><div class="stat"><b>${doneWeek.filter(i => i.kind === 'goal').length}</b>goals done this week</div><div class="stat"><b>${goals.length + tasks.length}</b>to decide</div></div>
    <h3>Goals that need a decision</h3>
    ${goals.length ? goals.map(g => `<div class="rv"><div><strong>${esc(g.title)}</strong> <span class="chip">${esc(kindLabel(g))}</span> <span class="muted">was ${esc(HL[g.horizon].toLowerCase())}</span></div>
      <div class="acts"><button class="btn sm y" data-act="extend" data-id="${esc(g.id)}">Keep for ${esc(HL[g.horizon].toLowerCase())}</button>
      <select class="btn sm" data-chg="rehorizon" data-id="${esc(g.id)}" aria-label="Move ${esc(g.title)} to"><option value="">Move to…</option>${hopts}</select>
      <button class="btn sm" data-act="complete" data-id="${esc(g.id)}">Mark done</button>
      <button class="btn sm danger" data-act="delete" data-id="${esc(g.id)}">Drop</button></div></div>`).join('')
      : '<p class="muted">No goals have slipped. Nice.</p>'}
    <h3>Tasks you keep carrying over</h3>
    ${tasks.length ? tasks.map(t => `<div class="rv"><div><strong>${esc(t.title)}</strong> <span class="chip carry">Carried over ×${t.carried}</span></div>
      <div class="acts">${['today', 'week', 'month', 'someday'].map(h => `<button class="btn sm" data-act="move" data-h="${h}" data-id="${esc(t.id)}">${esc(HL[h])}</button>`).join('')}
      <button class="btn sm danger" data-act="delete" data-id="${esc(t.id)}">Drop</button></div></div>`).join('')
      : '<p class="muted">Nothing carried over twice or more.</p>'}`;
}

function renderDone() {
  const weeks = doneByWeek(all());
  $('#v-done').innerHTML = `<h2>Done</h2>` + (weeks.length ? weeks.map(w => `<h3>Week of ${esc(fmt(fromYmd(w.week)))} <span class="muted" style="font-weight:600">· ${w.items.length}</span></h3>
    <ul class="list">${w.items.map(i => {
      const p = i.parent ? items.get(i.parent) : null;
      return `<li class="row is-done"><button class="btn sm" style="grid-row:span 2" data-act="undo" data-id="${esc(i.id)}" aria-label="Undo ${esc(i.title)}">Undo</button><span class="title">${esc(i.title)}</span><div class="meta"><span class="chip">${esc(kindLabel(i))}</span>${p ? `<span class="chip">${esc(p.title)}</span>` : ''}<span class="chip">${esc(fmt(new Date(i.doneAt || 0)))}</span></div></li>`;
    }).join('')}</ul>`).join('') : '<div class="empty">Finished goals and tasks will collect here, week by week.</div>');
}

const VIEWS = ['focus', 'plan', 'review', 'done'];
const view = () => { const h = location.hash.slice(1); return VIEWS.includes(h) ? h : 'focus'; };
function render() {
  const v = view();
  for (const n of VIEWS) $('#v-' + n).hidden = n !== v;
  document.querySelectorAll('nav a').forEach(a => { if (a.getAttribute('href') === '#' + v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (!ready) return;
  const n = (({ goals, tasks }) => goals.length + tasks.length)(reviewLists(all()));
  const b = $('#rv-count'); b.hidden = !n; b.textContent = String(n);
  if (v === 'focus') renderFocus(); else if (v === 'plan') renderPlan(); else if (v === 'review') renderReview(); else renderDone();
}
window.addEventListener('hashchange', render);

// ---------- quick add ----------
$('#q-h').innerHTML = HORIZONS.map(([h, l]) => `<option value="${h}">${esc(l)}</option>`).join('');
function enableQuick() { $('#q-title').disabled = false; $('#quick button').disabled = false; }
$('#quick').addEventListener('submit', (/** @type {Event} */ e) => {
  e.preventDefault();
  const title = $('#q-title').value.trim();
  if (!title || !ready) return;
  commit([newItem('task', title.slice(0, 200), { horizon: $('#q-h').value, parent: $('#q-g').value || null })]);
  $('#q-title').value = '';
});

// ---------- edit dialog ----------
/** @type {{it:Item, isNew:boolean}|null} */
let editing = null;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** @param {Item} src @param {boolean} isNew */
function openEdit(src, isNew) {
  const it = clone(src);
  editing = { it, isNew };
  const g = it.kind === 'goal';
  const hasSubGoals = g && kidsOf(it.id).some(k => k.kind === 'goal');
  const r = it.recur;
  const curParent = it.parent ? items.get(it.parent) : null;
  const parentOpts = g
    ? openGoals().filter(x => !x.parent && x.id !== it.id).sort(byPriority).map(x => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join('')
    : goalOptions();
  const extraParent = curParent && curParent.done ? `<option value="${esc(curParent.id)}">${esc(curParent.title)} (done)</option>` : '';
  const p = g ? progress(it, all()) : null;
  $('#ed-form').innerHTML = `<h2>${isNew ? 'New' : 'Edit'} ${esc(kindLabel(it).toLowerCase())}</h2>
    <label>Title<input id="f-title" required maxlength="200" value="${esc(it.title)}"></label>
    <div class="two">
      <label>${g ? 'Part of long goal' : 'Goal'}<select id="f-parent" ${hasSubGoals ? 'disabled title="This goal has short goals, so it stays a long goal"' : ''}><option value="">${g ? 'None (long goal)' : 'No goal'}</option>${parentOpts}${extraParent}</select></label>
      <label>When<select id="f-h">${HORIZONS.map(([h, l]) => `<option value="${h}" ${h === it.horizon ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label>Deadline<input type="date" id="f-due" value="${esc(it.due || '')}"></label>
    </div>
    <label class="inline"><input type="checkbox" id="f-star" ${it.star ? 'checked' : ''}> ★ Priority (pin to top)</label>
    ${g ? `<div><label class="inline"><input type="checkbox" id="f-ov" ${p && p.manual ? 'checked' : ''}> Set progress by hand</label>
        <div id="ov-box" ${p && p.manual ? '' : 'hidden'}><input type="range" id="f-ovv" min="0" max="100" step="5" value="${p ? p.pct : 0}" aria-label="Progress"> <span id="ov-out">${p ? p.pct : 0}%</span></div>
        <p class="muted" style="margin:4px 0 0;font-size:14px">Automatic: ${p ? `${p.done} of ${p.total} items done` : ''}</p></div>`
      : `<div class="two"><label>Repeat<select id="f-rep">
          <option value="none">Doesn’t repeat</option><option value="daily" ${r && r.type === 'daily' ? 'selected' : ''}>Every day</option>
          <option value="weekdays" ${r && r.type === 'weekdays' ? 'selected' : ''}>On chosen days</option><option value="times" ${r && r.type === 'times' ? 'selected' : ''}>Times per week</option></select></label>
        <label id="times-box" ${r && r.type === 'times' ? '' : 'hidden'}>Times per week<input type="number" id="f-times" min="1" max="14" value="${r && r.type === 'times' ? r.times : 3}"></label></div>
        <div class="days" id="days-box" ${r && r.type === 'weekdays' ? '' : 'hidden'}>${DAYS.map((d, i) => `<label><input type="checkbox" name="day" value="${i + 1}" ${r && r.type === 'weekdays' && r.days.includes(i + 1) ? 'checked' : ''}> ${d}</label>`).join('')}</div>`}
    <label>Notes<textarea id="f-notes" placeholder="${g ? 'Why does this matter?' : 'Details, links…'}">${esc(it.notes)}</textarea></label>
    ${isNew ? '' : `<label class="inline"><input type="checkbox" id="f-done" ${it.done ? 'checked' : ''}> ${it.recur ? 'Finished: stop repeating and archive' : 'Completed'}</label>`}
    <div class="foot">${isNew ? '' : `<button type="button" class="btn danger left" data-act="delete" data-id="${esc(it.id)}">Delete</button>`}
      <button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save</button></div>`;
  $('#f-parent').value = it.parent || '';
  $('#ed').showModal();
  $('#f-title').focus();
}
$('#ed-form').addEventListener('input', (/** @type {any} */ e) => {
  if (e.target.id === 'f-rep') { $('#times-box').hidden = e.target.value !== 'times'; $('#days-box').hidden = e.target.value !== 'weekdays'; }
  if (e.target.id === 'f-ov') $('#ov-box').hidden = !e.target.checked;
  if (e.target.id === 'f-ovv') $('#ov-out').textContent = e.target.value + '%';
});
$('#ed-form').addEventListener('submit', (/** @type {Event} */ e) => {
  e.preventDefault();
  if (!editing) return;
  const { it, isNew } = editing;
  const title = $('#f-title').value.trim();
  if (!title) { $('#f-title').focus(); return; }
  it.title = title;
  if (!$('#f-parent').disabled) it.parent = $('#f-parent').value || null;
  /** @type {Horizon} */ const h = $('#f-h').value;
  if (h !== it.horizon || isNew) { it.horizon = h; it.pk = periodKey(h, new Date()); it.carried = 0; it.review = false; }
  it.due = $('#f-due').value || null;
  it.star = $('#f-star').checked;
  it.notes = $('#f-notes').value;
  const wasDone = it.done;
  it.done = !!($('#f-done') && $('#f-done').checked);
  if (it.done && !wasDone) it.doneAt = Date.now();
  if (!it.done && wasDone) { it.doneAt = null; it.pk = periodKey(it.horizon, new Date()); it.review = false; }
  if (it.kind === 'task') {
    const r = $('#f-rep').value;
    if (it.recur && r === 'none') { it.pk = periodKey(it.horizon, new Date()); it.carried = 0; }
    it.recur = r === 'daily' ? { type: 'daily' }
      : r === 'weekdays' ? { type: 'weekdays', days: [...document.querySelectorAll('[name=day]:checked')].map(x => Number(/** @type {HTMLInputElement} */ (x).value)) }
      : r === 'times' ? { type: 'times', times: Math.max(1, Math.min(14, Number($('#f-times').value) || 3)) }
      : null;
    it.log = it.log || [];
  } else {
    it.override = $('#f-ov').checked ? Number($('#f-ovv').value) : null;
  }
  $('#ed').close();
  editing = null;
  commit([it]);
});

// ---------- delete ----------
/** @param {string} id */
function askDelete(id) {
  const it = items.get(id);
  if (!it) return;
  const ks = kidsOf(id);
  $('#cf-body').innerHTML = `<h2>Delete “${esc(it.title)}”?</h2>
    ${ks.length ? `<p>It has ${ks.length} item${ks.length > 1 ? 's' : ''} under it.</p>
      <label class="inline"><input type="radio" name="dm" value="keep" checked> Keep them as standalone items</label>
      <label class="inline"><input type="radio" name="dm" value="all"> Delete them too</label>` : '<p class="muted">This can’t be undone.</p>'}
    <div class="foot"><button class="btn" data-act="close">Cancel</button><button class="btn pri danger" data-act="confirm-delete" data-id="${esc(id)}">Delete</button></div>`;
  $('#cf').showModal();
}

// ---------- break down with Claude ----------
/** @type {AbortController|null} */ let bdAbort = null;
/** @type {{title:string, horizon:Horizon, tasks:{title:string, horizon:Horizon}[]}[]} */ let suggestions = [];
/** @param {unknown} v @param {Horizon} dflt @returns {Horizon} */
const asH = (v, dflt) => (HORIZONS.some(([h]) => h === v) ? /** @type {Horizon} */ (v) : dflt);
/** @param {string} id */
async function breakdown(id) {
  const g = items.get(id);
  if (!g || !sample) return;
  const body = $('#bd-body');
  body.innerHTML = `<h2>Breaking down “${esc(g.title)}”</h2><p class="muted">Asking Claude for milestones and next steps…</p><div class="foot"><button class="btn" data-act="close">Cancel</button></div>`;
  $('#bd').showModal();
  bdAbort = new AbortController();
  const existing = kidsOf(id).map(k => `- ${kindLabel(k)}: ${k.title}${k.done ? ' (done)' : ''}`).join('\n') || '(nothing yet)';
  const prompt = `You help a person break a long-term goal into a plan.
Today is ${ymd(new Date())}.
Long goal: ${g.title}
Timeframe: ${HL[g.horizon]}${g.due ? `, deadline ${g.due}` : ''}
Notes: ${g.notes || '(none)'}
Already planned under it:
${existing}

Suggest 3 to 5 short-term goals (milestones) that together reach the long goal, each with 2 to 4 concrete next-action tasks. Do not repeat what is already planned. Keep titles under 80 characters.
Horizon values: short goals use "week", "month" or "year"; tasks use "today", "week" or "month".
Reply with JSON only, in this shape: {"shortGoals":[{"title":"...","horizon":"month","tasks":[{"title":"...","horizon":"week"}]}]}`;
  try {
    const v = await sample.json(prompt, { signal: bdAbort.signal });
    const list = Array.isArray(v && v.shortGoals) ? v.shortGoals : [];
    suggestions = list.filter((/** @type {any} */ s) => s && typeof s.title === 'string').slice(0, 8).map((/** @type {any} */ s) => ({
      title: s.title.trim().slice(0, 200), horizon: asH(s.horizon, 'month'),
      tasks: (Array.isArray(s.tasks) ? s.tasks : []).filter((/** @type {any} */ t) => t && typeof t.title === 'string').slice(0, 8)
        .map((/** @type {any} */ t) => ({ title: t.title.trim().slice(0, 200), horizon: asH(t.horizon, 'week') })),
    }));
    if (!suggestions.length) throw { code: 'empty' };
    body.innerHTML = `<h2>Suggested plan for “${esc(g.title)}”</h2><p class="muted">Untick anything you don’t want. A task whose short goal is unticked goes straight under the long goal.</p>
      ${suggestions.map((s, i) => `<div class="sug"><label class="inline"><input type="checkbox" data-s="${i}" checked> <strong>${esc(s.title)}</strong> <span class="chip">${esc(HL[s.horizon])}</span></label>
        ${s.tasks.map((t, j) => `<label class="inline t"><input type="checkbox" data-s="${i}" data-t="${j}" checked> ${esc(t.title)} <span class="chip">${esc(HL[t.horizon])}</span></label>`).join('')}</div>`).join('')}
      <div class="foot"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="add-suggestions" data-id="${esc(id)}">Add selected</button></div>`;
  } catch (/** @type {any} */ e) {
    if (e && e.name === 'AbortError') return;
    if (e && e.code === 'not_granted') { sample = null; render(); }
    body.innerHTML = `<h2>Couldn’t get suggestions</h2><p class="muted">${e && e.code === 'rate_limited' ? 'Too many requests just now. Try again in a minute.' : 'Claude didn’t return a usable plan. Try again, or add short goals yourself.'}</p><div class="foot"><button class="btn" data-act="close">Close</button></div>`;
  }
}
/** @param {string} id */
function addSuggestions(id) {
  /** @type {Item[]} */ const out = [];
  const box = $('#bd-body');
  const on = (/** @type {string} */ sel) => !!box.querySelector(sel)?.checked;
  suggestions.forEach((s, i) => {
    let parent = id;
    if (on(`input[data-s="${i}"]:not([data-t])`)) { const sg = newItem('goal', s.title, { horizon: s.horizon, parent: id }); out.push(sg); parent = sg.id; }
    s.tasks.forEach((t, j) => { if (on(`input[data-s="${i}"][data-t="${j}"]`)) out.push(newItem('task', t.title, { horizon: t.horizon, parent })); });
  });
  $('#bd').close();
  if (out.length) { commit(out); toast(`Added ${out.length} item${out.length > 1 ? 's' : ''}`); }
}

// ---------- toast ----------
/** @type {any} */ let toastTimer = 0;
/** @type {(() => void)|null} */ let toastUndo = null;
/** @param {string} msg @param {() => void} [undo] */
function toast(msg, undo) {
  const t = $('#toast');
  toastUndo = undo || null;
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button data-act="toast-undo">Undo</button>' : ''}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; toastUndo = null; }, 5000);
}

// ---------- actions ----------
/** @param {string} id @param {Partial<Item>} patch */
const patch = (id, patch) => { const o = items.get(id); if (o) commit([{ ...clone(o), ...patch }]); };

/** @type {Record<string, (id: string, el: HTMLElement) => void>} */
const actions = {
  toggle(id) {
    const o = items.get(id); if (!o) return;
    const now = new Date();
    if (o.recur) { commit([toggleToday(clone(o), now)]); return; }
    const done = !o.done;
    commit([{ ...clone(o), done, doneAt: done ? Date.now() : null, pk: done ? o.pk : periodKey(o.horizon, now) }]);
    if (done) toast(`Done: ${o.title}`, () => commit([clone(o)]));
  },
  edit(id) { const o = items.get(id); if (o) openEdit(o, false); },
  'new-goal'() { openEdit(newItem('goal', '', { horizon: 'year' }), true); },
  'new-task'() { openEdit(newItem('task', '', { horizon: 'today' }), true); },
  'add-short'(id) { openEdit(newItem('goal', '', { horizon: 'month', parent: id }), true); },
  'add-task'(id) { openEdit(newItem('task', '', { horizon: 'week', parent: id }), true); },
  complete(id) {
    const o = items.get(id); if (!o) return;
    commit([{ ...clone(o), done: true, doneAt: Date.now(), review: false }]);
    toast(`Done: ${o.title}`, () => commit([clone(o)]));
  },
  undo(id) { const o = items.get(id); if (o) patch(id, { done: false, doneAt: null, review: false, pk: periodKey(o.horizon, new Date()) }); },
  extend(id) { const o = items.get(id); if (o) patch(id, { review: false, pk: periodKey(o.horizon, new Date()) }); },
  move(id, el) { const h = /** @type {Horizon} */ (el.dataset.h); patch(id, { horizon: h, pk: periodKey(h, new Date()), carried: 0 }); },
  delete(id) { if ($('#ed').open) $('#ed').close(); askDelete(id); },
  'confirm-delete'(id) {
    const m = /** @type {HTMLInputElement|null} */ (document.querySelector('[name=dm]:checked'));
    const r = deleteItem(all(), id, m && m.value === 'all' ? 'all' : 'keep');
    $('#cf').close();
    commit(r.save, r.remove);
  },
  breakdown(id) { breakdown(id); },
  'add-suggestions'(id) { addSuggestions(id); },
  export() {
    $('#ex-text').value = JSON.stringify({ app: 'goals-tasks', version: 1, exported: new Date().toISOString(), items: all() }, null, 2);
    $('#ex-msg').textContent = '';
    $('#ex').showModal();
  },
  'copy-export'() {
    navigator.clipboard.writeText($('#ex-text').value)
      .then(() => { $('#ex-msg').textContent = 'Copied'; })
      .catch(() => { $('#ex-text').select(); $('#ex-msg').textContent = 'Press Ctrl+C (⌘C) to copy'; });
  },
  close(_, el) { const d = el.closest('dialog'); if (d) d.close(); if (bdAbort) { bdAbort.abort(); bdAbort = null; } editing = null; },
  'toast-undo'() { const u = toastUndo; $('#toast').hidden = true; toastUndo = null; if (u) u(); },
};
document.addEventListener('click', e => {
  const el = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-act]'));
  if (!el) return;
  const fn = actions[el.dataset.act || ''];
  if (fn) { e.preventDefault(); fn(el.dataset.id || '', el); }
});
document.addEventListener('change', e => {
  const el = /** @type {HTMLSelectElement} */ (e.target);
  if (el.dataset.chg === 'rehorizon' && el.value) {
    const h = /** @type {Horizon} */ (el.value);
    patch(el.dataset.id || '', { horizon: h, pk: periodKey(h, new Date()), review: false });
  }
});
document.addEventListener('toggle', e => {
  const d = /** @type {HTMLDetailsElement} */ (e.target);
  if (d.matches && d.matches('details.goal') && d.dataset.id) { if (d.open) closed.delete(d.dataset.id); else closed.add(d.dataset.id); }
}, true);
document.querySelectorAll('dialog').forEach(d => d.addEventListener('close', () => { if (d.id === 'bd' && bdAbort) { bdAbort.abort(); bdAbort = null; } }));

render();
start();
