import * as S from './schedule.js';
import { STR, detectLang, ordinal, describeRepeat } from './i18n.js';
import { createHouse, normalizeHouse, emptyHouse } from './house.js';

const VERSION = '1.8.0';
const KEY = 'todo.v1';
const DEFAULT_SETTINGS = {
  lang: 'auto', theme: 'auto', overdueInToday: true, autoComplete: true, upcomingMode: 'week',
  swipe: true, swipeTipShown: false, collapsed: ['finished'],
};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// Time of day: a task's time is null, a slot name, or an exact 'HH:MM'.
// (Defined before load(), which validates stored times.)
const TIME_SLOTS = { morning: 8 * 60, midday: 12 * 60, afternoon: 15 * 60, evening: 19 * 60 };
const TIME_ICONS = { morning: '🌅', midday: '☀️', afternoon: '🌤️', evening: '🌙' };
const EXACT_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
// Room colours (mid tones that work on light and dark backgrounds).
const PALETTE = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#64748b'];

let db = load();
let lang = 'en';
let view = 'today';
let today = S.todayKey();
let search = '';
let catFilter = null;

/* ================= storage ================= */

function normalize(d) {
  d.version = 1;
  d.settings = Object.assign({}, DEFAULT_SETTINGS, d.settings || {});
  d.tasks = (Array.isArray(d.tasks) ? d.tasks : []).filter((x) => x && x.id && x.title);
  for (const x of d.tasks) {
    x.history = Array.isArray(x.history) ? x.history : [];
    x.priority = Number.isInteger(x.priority) ? x.priority : 1;
    x.checklist = (Array.isArray(x.checklist) ? x.checklist : [])
      .filter((c) => c && typeof c.text === 'string' && c.text.trim())
      .map((c) => ({ id: String(c.id || uid()), text: c.text, done: !!c.done }));
    x.time = validTime(x.time);
    if (!Number.isFinite(x.order)) delete x.order;
    x.category = typeof x.category === 'string' ? x.category.trim() : '';
  }
  d.house = normalizeHouse(d.house); // the Home tab's floor plan
  // Room (category) looks: { [name]: { icon?: string, color?: string } }
  const rooms = d.rooms && typeof d.rooms === 'object' && !Array.isArray(d.rooms) ? d.rooms : {};
  d.rooms = {};
  for (const [name, meta] of Object.entries(rooms)) {
    const n = String(name).trim();
    if (!n || !meta || typeof meta !== 'object') continue;
    const m = {};
    if (typeof meta.icon === 'string') m.icon = firstGrapheme(meta.icon);
    if (PALETTE.includes(meta.color)) m.color = meta.color;
    d.rooms[n] = m;
  }
  return d;
}

/* ----- rooms ----- */

/**
 * The first user-perceived character of a string — keeps emoji like 👨‍👩‍👧 or flags whole
 * (they consist of several code points).
 */
function firstGrapheme(v) {
  const s = String(v).trim();
  if (!s) return '';
  let g;
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    g = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)[Symbol.iterator]().next().value.segment;
  } else {
    g = [...s].slice(0, 2).join('');
  }
  return g.length <= 32 ? g : '';
}

/** Icon guessed from a room's name (English and German) until the user picks one. */
const ICON_GUESSES = [
  [/\bstairs?\b|\bstaircase|treppe/i, '🪜'], // not "Upstairs bathroom"/"Downstairs WC"
  [/kitchen|küche|kueche|cook|koch/i, '🍳'], [/bath|bad|wc|toilet|dusche|shower/i, '🛁'],
  [/garden|garten|yard|balkon|balcony|plant|pflanz/i, '🌱'], [/living|wohn|lounge|sofa/i, '🛋️'],
  [/bed|schlaf/i, '🛏️'], [/laundry|wäsche|waesche/i, '🧺'], [/\bcars?\b|\bauto\b|garage/i, '🚗'],
  [/office|büro|buero|work|arbeit/i, '💼'], [/shop|einkauf|groceries/i, '🛒'],
  [/\bpets?\b|\bcats?\b|\bdogs?\b|katze|hund|haustier/i, '🐾'],
  [/trash|müll|muell|garbage|\bbins?\b/i, '🗑️'], [/\bkids?\b|kinder|child|baby/i, '🧸'], [/health|gesund|medic|arzt|doctor/i, '💊'],
  [/money|finan|geld|bill|rechnung|bank/i, '💰'], [/clean|putz/i, '🧽'], [/house|haus|home|wohnung/i, '🏠'],
];

/** Stable automatic colour for a room name. */
function autoColor(name) {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** Icon and colour for a room: what the user chose, else automatic. */
function roomMeta(name) {
  const m = db.rooms[name] || {};
  const guess = (ICON_GUESSES.find(([re]) => re.test(name)) || [])[1] || '';
  return { icon: m.icon !== undefined ? m.icon : guess, color: m.color || autoColor(name) };
}

/** All room names: saved rooms plus categories used by tasks. */
function allRooms() {
  const names = new Set(Object.keys(db.rooms));
  for (const x of db.tasks) if (x.category) names.add(x.category);
  return [...names].sort((a, b) => a.localeCompare(b, locale()));
}

/** Coloured room chip used in lists, filters and pickers. */
function roomChip(name, cls = 'cat') {
  const { icon, color } = roomMeta(name);
  return `<span class="${cls}" style="--c:${color}">${icon ? `${esc(icon)} ` : ''}${esc(name)}</span>`;
}

/* ----- time of day ----- */

function validTime(v) {
  return (typeof v === 'string' && (v in TIME_SLOTS || EXACT_TIME.test(v))) ? v : null;
}

/** Minutes since midnight used for sorting; tasks without a time sort after timed ones. */
function timeRank(x) {
  if (!x.time) return 24 * 60;
  if (x.time in TIME_SLOTS) return TIME_SLOTS[x.time];
  const [h, m] = x.time.split(':').map(Number);
  return h * 60 + m;
}

const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.tasks)) return normalize(d);
  } catch (e) { /* ignore corrupt data */ }
  return normalize({});
}

function save() {
  localStorage.setItem(KEY, JSON.stringify(db));
}

const find = (id) => db.tasks.find((x) => x.id === id);

/* ================= i18n & formatting ================= */

function t(key, vars = {}) {
  let s = STR[lang][key] ?? STR.en[key] ?? key;
  if (Array.isArray(s)) s = s[vars.n === 1 ? 0 : 1];
  return String(s).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}

const locale = () => (lang === 'de' ? 'de-DE' : 'en-GB');
const dtf = (opts) => new Intl.DateTimeFormat(locale(), opts);

const fmt = {
  // 2024-01-01 was a Monday, so day `iso` of Jan 2024 has ISO weekday `iso`.
  wdShort: (iso) => dtf({ weekday: 'short' }).format(new Date(2024, 0, iso, 12)),
  wdLong: (iso) => dtf({ weekday: 'long' }).format(new Date(2024, 0, iso, 12)),
  monthDay: (k) => dtf({ day: 'numeric', month: 'short' }).format(S.parse(k)),
  date: (k) => {
    const d = S.parse(k);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return dtf(sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
  },
  dateWd: (k) => {
    const d = S.parse(k);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return dtf(sameYear ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(d);
  },
  full: (k) => dtf({ weekday: 'long', day: 'numeric', month: 'long' }).format(S.parse(k)),
};

/** "today", "tomorrow", "Friday", "3 Dec" … */
function rel(k) {
  const d = S.diffDays(today, k);
  if (d === 0) return t('rToday');
  if (d === 1) return t('rTomorrow');
  if (d === -1) return t('rYesterday');
  if (d > 1 && d < 7) return fmt.wdLong(S.isoWeekday(k));
  return fmt.date(k);
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** "🌅 Morning" / "🕒 14:30" (locale-formatted). */
function timeLabel(v) {
  if (v in TIME_SLOTS) return `${TIME_ICONS[v]} ${t('t_' + v)}`;
  const [h, m] = v.split(':').map(Number);
  return `🕒 ${dtf({ hour: 'numeric', minute: '2-digit' }).format(new Date(2024, 0, 1, h, m))}`;
}

const helpers = { isoWeekday: S.isoWeekday, nthOfMonth: S.nthOfMonth, parse: S.parse };
const describe = (x) => describeRepeat(lang, x, fmt, helpers);

function applyLanguage() {
  lang = db.settings.lang === 'auto' ? detectLang() : db.settings.lang;
  document.documentElement.lang = lang;
  $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $$('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $$('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
  buildWeekdayButtons();
}

function applyTheme() {
  const th = db.settings.theme;
  if (th === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = th;
}

/* ================= task actions ================= */

let toastTimer = null;
function toast(msg, undo, ms) {
  const el = $('#toast');
  $('#toastMsg').textContent = msg;
  const btn = $('#toastUndo');
  btn.hidden = !undo;
  btn.onclick = () => { el.hidden = true; undo(); };
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms || (undo ? 6000 : 3000));
}

/** Snapshot a task so any action can be undone. */
function withUndo(x, fn) {
  const snap = clone(x);
  fn();
  save();
  return () => {
    const i = db.tasks.findIndex((y) => y.id === snap.id);
    if (i >= 0) db.tasks[i] = snap; else db.tasks.push(snap);
    save();
    render();
  };
}

function finish(x) {
  x.done = true;
  x.doneDate = today;
}

/** Mark done (or skip) — the next due date jumps to the next future occurrence. */
function complete(x, action = 'done') {
  const undo = withUndo(x, () => {
    // Remember which checklist items were ticked so "Done today" can restore them.
    const checks = x.checklist.filter((c) => c.done).map((c) => c.id);
    x.history.unshift({ date: today, action, due: x.due || null, checks });
    x.history = x.history.slice(0, 100);
    if (action === 'done') x.lastDone = today;
    if (!x.repeat) { finish(x); return; }
    x.count = (x.count || 0) + 1;
    const r = x.repeat;
    const next = r.endType === 'count' && x.count >= r.endCount ? null : S.dueAfter(x, today, action);
    if (next) {
      x.due = next;
      x.checklist.forEach((c) => { c.done = false; }); // fresh checklist for the next time
    } else {
      finish(x);
    }
  });

  let msg;
  if (x.done && x.repeat) msg = t('toastEnded', { t: x.title });
  else if (action === 'skip') msg = t('toastSkipped', { d: rel(x.due) });
  else if (x.repeat) msg = t('toastDoneNext', { t: x.title, d: rel(x.due) });
  else msg = t('toastDone', { t: x.title });

  animateOut(x.id, () => { render(); toast(msg, undo); });
}

/** Revert today's completion (tapping a checked item in "Done today"). */
function uncomplete(x) {
  const h = x.history[0];
  if (h && h.date === today) {
    x.history.shift();
    x.due = h.due;
    if (x.repeat) x.count = Math.max(0, (x.count || 0) - 1);
    if (Array.isArray(h.checks)) x.checklist.forEach((c) => { c.done = h.checks.includes(c.id); });
    x.lastDone = (x.history.find((e) => e.action === 'done') || {}).date || null;
  }
  x.done = false;
  delete x.doneDate;
  save();
  render();
}

/** Date a task moves to when postponed: tomorrow, or one more day if it's already planned later. */
const postponeTarget = (x) => S.addDays(S.maxKey(x.due || today, today), 1);

function postpone(x) {
  const target = postponeTarget(x);
  const undo = withUndo(x, () => { x.due = target; });
  const msg = target === S.addDays(today, 1) ? t('toastPostponed') : t('toastPostponedTo', { d: rel(target) });
  animateOut(x.id, () => { render(); toast(msg, undo); });
}

function removeTask(x) {
  if (!confirm(t('confirmDelete', { t: x.title }))) return false;
  const i = db.tasks.indexOf(x);
  db.tasks.splice(i, 1);
  save();
  render();
  toast(t('toastDeleted'), () => { db.tasks.splice(i, 0, x); save(); render(); });
  return true;
}

function animateOut(id, done) {
  // The week view can list a task several times; animate its real open row
  // (never a projected, past or "done today" row).
  const li = $(`.task[data-id="${CSS.escape(id)}"]:not([data-ctx="proj"]):not([data-ctx="hist"]):not([data-ctx="done"])`);
  if (!li) { done(); return; }
  li.classList.add('leaving');
  setTimeout(done, 220);
}

/* ================= rendering ================= */

const byPrioTitle = (a, b) => b.priority - a.priority || a.title.localeCompare(b.title, locale());
/** Within a day: by time of day first (untimed last), then priority and title. */
/** The user's own order (set by dragging); tasks never dragged come after, by priority and title. */
const byManual = (a, b) => (a.order ?? 1e15) - (b.order ?? 1e15) || byPrioTitle(a, b);
const byTime = (a, b) => timeRank(a) - timeRank(b) || byManual(a, b);
const byDue = (a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || byTime(a, b);

function classify() {
  const active = db.tasks.filter((x) => !x.done);
  return {
    overdue: active.filter((x) => x.due && x.due < today).sort(byDue),
    today: active.filter((x) => x.due === today).sort(byTime),
    anytime: active.filter((x) => !x.due).sort(byTime),
    upcoming: active.filter((x) => x.due && x.due > today).sort(byDue),
    doneToday: db.tasks.filter((x) => x.history[0] && x.history[0].date === today && x.history[0].action === 'done')
      .sort(byPrioTitle),
    active,
    finished: db.tasks.filter((x) => x.done).sort((a, b) => (b.doneDate || '').localeCompare(a.doneDate || '')),
  };
}

const REORDERABLE = new Set(['today', 'anytime', 'all']);

/**
 * ctx: where the item is shown — 'today' | 'overdue' | 'upcoming' | 'anytime' | 'all'
 *   | 'done' (completed today, can be undone) | 'hist' (completed on a past day, read-only)
 *   | 'proj' (a future date a repeating task is expected on, read-only)
 */
function itemHTML(x, ctx) {
  const cls = ['task', 'prio-' + x.priority];
  const ghost = ctx === 'proj' || ctx === 'hist'; // display-only rows in the week view
  const isOver = !ghost && x.due && x.due < today && !x.done;
  if (isOver) cls.push('overdue');
  if (ctx === 'proj') cls.push('projected');
  const checked = ctx === 'done' || ctx === 'hist' || (x.done && ctx !== 'proj');
  if (checked) cls.push('is-done');

  const meta = [];
  if (x.time) {
    // An exact time that has passed is highlighted on open rows (overdue tasks: always).
    const passed = !ghost && !checked && x.due && EXACT_TIME.test(x.time)
      && (x.due < today || (x.due === today && timeRank(x) < nowMinutes()));
    meta.push(`<span class="time${passed ? ' soon' : ''}">${esc(timeLabel(x.time))}</span>`);
  }
  if (x.category) meta.push(roomChip(x.category));

  if (ctx === 'proj') {
    // "count from completion" dates move if the task is done late, so they are only approximate
    if (x.repeat && x.repeat.fromDone) meta.push(`<span>${esc(t('approx'))}</span>`);
  } else if (ctx === 'done' || ctx === 'hist') {
    if (ctx === 'done' && x.repeat && !x.done && x.due) meta.push(`<span>${esc(t('dueRel', { d: rel(x.due) }))}</span>`);
  } else if (x.done) {
    meta.push(`<span>${esc(t('doneOn', { d: fmt.date(x.doneDate || today) }))}</span>`);
  } else if (isOver) {
    const n = S.diffDays(x.due, today);
    let s = t('daysOverdue', { n });
    const missed = S.missedCount(x, today);
    if (missed > 1) s += ' · ' + t('missed', { n: missed });
    meta.push(`<span class="late">${esc(s)}</span>`);
  } else if (ctx === 'all' || ctx === 'room') {
    if (x.due) meta.push(`<span class="${x.due === today ? 'soon' : ''}">${esc(t('dueRel', { d: rel(x.due) }))}</span>`);
    else meta.push(`<span>${esc(t('noDate'))}</span>`);
  }

  if (x.repeat) meta.push(`<span>↻ ${esc(describe(x))}</span>`);
  if (x.repeat && x.lastDone && ctx !== 'done' && !ghost) meta.push(`<span>${esc(t('lastDone', { d: rel(x.lastDone) }))}</span>`);

  // Checklist: progress chip that expands the items inline (not for "Done today",
  // where a repeating task's checklist has already been reset for next time, nor for
  // read-only week-view rows).
  const cl = x.checklist;
  let sub = '';
  if (cl.length && ctx !== 'done' && !ghost) {
    const n = cl.filter((c) => c.done).length;
    const open = !!x.clOpen;
    meta.unshift(`<button type="button" class="cl-toggle${n === cl.length ? ' full' : ''}" aria-expanded="${open}"
      aria-label="${esc(t('checklist'))} ${n}/${cl.length}">☑ ${n}/${cl.length} <span class="caret">${open ? '▴' : '▾'}</span></button>`);
    if (open) {
      sub = `<ul class="sub">${cl.map((c) => `<li>
        <button type="button" class="sub-item${c.done ? ' on' : ''}" data-item="${esc(c.id)}" role="checkbox" aria-checked="${c.done}">
          <span class="box"></span><span class="txt">${esc(c.text)}</span>
        </button></li>`).join('')}</ul>`;
    }
  }

  const note = x.notes ? `<div class="t-notes">${esc(x.notes.split('\n')[0])}</div>` : '';
  const flag = x.priority === 2 ? '<span class="prio-flag">!</span>' : '';

  // Open, real rows can be swiped: right = done, left = postpone.
  const swipeAttrs = !ghost && !checked && db.settings.swipe
    ? ` data-swipe data-sr="${esc('✓ ' + t('markDone'))}" data-sl="${esc((postponeTarget(x) === S.addDays(today, 1) ? t('postpone') : t('plusOneDay')) + ' →')}"`
    : '';

  // Lists in the user's own order (Today, Anytime, All) get a drag handle.
  const grip = REORDERABLE.has(ctx) && !checked
    ? `<button type="button" class="grip" aria-label="${esc(t('reorder'))}: ${esc(x.title)}" title="${esc(t('reorder'))}">⠿</button>`
    : '';

  // data-trank: tasks can only be reordered among others with the same time of day.
  // (In All, which isn't split by day, the whole list is one group.)
  return `<li class="${cls.join(' ')}" data-id="${esc(x.id)}" data-ctx="${ctx}" data-trank="${ctx === 'all' ? 0 : timeRank(x)}"${swipeAttrs}>
   <div class="row">
    ${ghost
    ? `<button class="check" disabled tabindex="-1" aria-label="${esc(t(ctx === 'hist' ? 'hDone' : 'planned'))}"></button>`
    : `<button class="check" aria-label="${esc(t(checked ? 'undo' : 'markDone'))}"></button>`}
    <div class="body">
      <div class="t-main" role="button" tabindex="0">
        <div class="t-title">${flag}${esc(x.title)}</div>
        ${note}
      </div>
      ${meta.length ? `<div class="t-meta">${meta.join('')}</div>` : ''}
      ${sub}
    </div>
    ${grip}
   </div>
  </li>`;
}

function sectionHTML(id, title, items, ctx, extra = '') {
  if (!items.length) return '';
  const collapsed = db.settings.collapsed.includes(id);
  return `<section class="section s-${id}${collapsed ? ' collapsed' : ''}" data-section="${id}">
    <button class="section-head" data-toggle="${id}">
      <span>${esc(title)}</span><span class="count">${items.length}</span>
      ${extra}
      <span class="caret">▾</span>
    </button>
    <ul class="tasks">${items.map((x) => itemHTML(x, ctx)).join('')}</ul>
  </section>`;
}

function groupedByDate(items, ctx) {
  const groups = new Map();
  for (const x of items) {
    if (!groups.has(x.due)) groups.set(x.due, []);
    groups.get(x.due).push(x);
  }
  let html = '';
  for (const [due, list] of groups) {
    const d = S.diffDays(today, due);
    const title = Math.abs(d) <= 1 ? `${cap(rel(due))} · ${fmt.dateWd(due)}` : fmt.dateWd(due);
    html += `<section class="section${ctx === 'overdue' ? ' s-overdue' : ''}">
      <div class="section-head"><span>${esc(title)}</span></div>
      <ul class="tasks">${list.map((x) => itemHTML(x, ctx)).join('')}</ul>
    </section>`;
  }
  return html;
}

const emptyHTML = (icon, text) => `<div class="empty"><span class="big">${icon}</span>${esc(text)}</div>`;

/* ----- week view ----- */

let weekOffset = 0; // 0 = this week, -1 = last week, 1 = next week …

/** ISO 8601 week number (weeks start on Monday; week 1 contains the year's first Thursday). */
function isoWeekNumber(k) {
  const thursday = S.addDays(k, 4 - S.isoWeekday(k));
  return Math.floor(S.diffDays(`${thursday.slice(0, 4)}-01-01`, thursday) / 7) + 1;
}

/**
 * Future dates within [from, to] on which a repeating task is expected, AFTER its real
 * open instance. The real instance sits on its due date, or on today when overdue —
 * missed dates are never projected, matching how completing it skips them.
 */
function projectedDates(x, from, to) {
  const r = x.repeat;
  if (!r || x.done || !x.due) return [];
  const base = S.maxKey(x.due, today);
  let left = r.endType === 'count' ? (r.endCount || 1) - (x.count || 0) - 1 : Infinity;
  const out = [];
  if (r.fromDone) {
    // Assumes each time is done on its due date.
    let d = base;
    for (let i = 0; i < 1000 && left > 0; i++) {
      d = S.addUnit(d, r.unit, Math.max(1, r.every | 0));
      if (d > to || (r.endType === 'date' && r.endDate && d > r.endDate)) break;
      left--;
      if (d >= from) out.push(d);
    }
    return out;
  }
  // Fixed schedule: jump straight to the window, unless occurrences have to be counted.
  let d = left === Infinity ? S.maxKey(base, S.addDays(from, -1)) : base;
  for (let i = 0; i < 1000 && left > 0; i++) {
    d = S.nextOccurrence(x, d);
    if (!d || d > to) break;
    left--;
    if (d >= from) out.push(d);
  }
  return out;
}

function weekView() {
  const ws = S.addDays(today, 1 - S.isoWeekday(today) + 7 * weekOffset);
  const days = Array.from({ length: 7 }, (_, i) => S.addDays(ws, i));
  const we = days[6];
  const byDay = new Map(days.map((d) => [d, []]));
  const add = (d, x, ctx, order) => { if (byDay.has(d)) byDay.get(d).push({ x, ctx, order }); };

  for (const x of db.tasks) {
    // What was finished on each day (only today's latest completion can be undone).
    x.history.forEach((h, i) => {
      if (h.action === 'done' && byDay.has(h.date)) add(h.date, x, h.date === today && i === 0 ? 'done' : 'hist', 3);
    });
    if (x.done || !x.due) continue;
    const overdue = x.due < today;
    add(overdue ? today : x.due, x, overdue ? 'overdue' : 'upcoming', overdue ? 0 : 1);
    for (const d of projectedDates(x, ws, we)) add(d, x, 'proj', 2);
  }

  let open = 0;
  const strip = days.map((d) => {
    const n = byDay.get(d).filter((e) => e.ctx !== 'done' && e.ctx !== 'hist').length;
    open += n;
    const late = byDay.get(d).some((e) => e.ctx === 'overdue');
    const cls = ['wd', d === today ? 'today' : '', d < today ? 'past' : ''].filter(Boolean).join(' ');
    const label = fmt.full(d) + (n ? `, ${t('plannedCount', { n })}` : '') + (late ? `, ${t('overdue')}` : '');
    return `<button type="button" class="${cls}" data-jump="${d}" aria-label="${esc(label)}">
      <span>${esc(fmt.wdShort(S.isoWeekday(d)).replace(/\.$/, ''))}</span>
      <b>${S.parse(d).getDate()}</b>
      <i class="${late ? 'late' : ''}">${n || ''}</i>
    </button>`;
  }).join('');

  const sections = days.map((d) => {
    const items = byDay.get(d).sort((a, b) => a.order - b.order || byTime(a.x, b.x));
    const label = `${cap(fmt.wdLong(S.isoWeekday(d)))}, ${fmt.date(d)}`;
    const tag = d === today ? `<span class="day-tag">${esc(cap(t('rToday')))}</span>` : '';
    return `<section class="section day${d === today ? ' is-today' : ''}${d < today ? ' is-past' : ''}" id="day-${d}">
      <div class="section-head"><span>${esc(label)}</span>${tag}</div>
      ${items.length
    ? `<ul class="tasks">${items.map((e) => itemHTML(e.x, e.ctx)).join('')}</ul>`
    : `<p class="day-empty">${esc(t('nothingPlanned'))}</p>`}
    </section>`;
  }).join('');

  const range = `${fmt.date(ws)} – ${fmt.date(we)}`;
  const nav = `<div class="weeknav">
      <button type="button" class="icon-btn" data-week="-1" aria-label="${esc(t('prevWeek'))}">‹</button>
      <button type="button" class="wk-label" data-week="0" title="${esc(t('thisWeek'))}">
        <span>${esc(range)}</span>
        <small>${esc(t('weekNo', { n: isoWeekNumber(ws) }))}${weekOffset ? ` · ${esc(t('backToThisWeek'))}` : ''}</small>
      </button>
      <button type="button" class="icon-btn" data-week="1" aria-label="${esc(t('nextWeek'))}">›</button>
    </div>
    <div class="weekstrip">${strip}</div>`;

  return { html: nav + sections, sub: t(weekOffset === 0 ? 'weekOpenThis' : 'weekOpen', { n: open }) };
}

function modeSwitchHTML(mode) {
  return `<div class="seg" role="group">
    <button type="button" data-mode="list" aria-pressed="${mode === 'list'}" class="${mode === 'list' ? 'on' : ''}">${esc(t('modeList'))}</button>
    <button type="button" data-mode="week" aria-pressed="${mode === 'week'}" class="${mode === 'week' ? 'on' : ''}">${esc(t('modeWeek'))}</button>
  </div>`;
}

function render() {
  cancelSwipe(); // the row under the finger is about to be replaced
  cancelDrag();
  today = S.todayKey();
  const c = classify();
  const list = $('#list');
  const showOverdueInToday = db.settings.overdueInToday;

  // badges
  const todayCount = c.today.length + (showOverdueInToday ? c.overdue.length : 0);
  setBadge('#badge-today', todayCount);
  setBadge('#badge-overdue', c.overdue.length);
  if (navigator.setAppBadge) {
    const n = c.today.length + c.overdue.length;
    (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  }

  $$('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $('#toolbar').hidden = view !== 'all';
  $('#viewTitle').textContent = t(view);

  let html = '';
  let sub = '';

  if (view === 'today') {
    const open = c.today.length + (showOverdueInToday ? c.overdue.length : 0);
    sub = `${cap(fmt.full(today))} · ${open ? t('leftToday', { n: open }) : t('allDone')}`;
    if (showOverdueInToday) html += sectionHTML('overdue', t('overdue'), c.overdue, 'overdue');
    if (c.today.length) html += sectionHTML('today', t('today'), c.today, 'today');
    else if (!open) html += emptyHTML(c.doneToday.length ? '🎉' : '☀️', t('emptyToday'));
    html += sectionHTML('anytime', t('anytime'), c.anytime, 'anytime');
    html += sectionHTML('doneToday', t('doneToday'), c.doneToday, 'done');
  } else if (view === 'house') {
    sub = house.subtitle();
    html = house.viewHTML();
  } else if (view === 'overdue') {
    sub = c.overdue.length ? t('overdueCount', { n: c.overdue.length }) : '';
    html = c.overdue.length ? groupedByDate(c.overdue, 'overdue') : emptyHTML('👌', t('emptyOverdue'));
  } else if (view === 'upcoming') {
    const mode = db.settings.upcomingMode === 'list' ? 'list' : 'week';
    html = modeSwitchHTML(mode);
    if (mode === 'week') {
      const w = weekView();
      html += w.html;
      sub = w.sub;
    } else {
      sub = c.upcoming.length ? t('plannedCount', { n: c.upcoming.length }) : '';
      html += c.upcoming.length ? groupedByDate(c.upcoming, 'upcoming') : emptyHTML('🗓️', t('emptyUpcoming'));
    }
  } else {
    renderCategoryChips();
    const q = search.trim().toLowerCase();
    const match = (x) => (!catFilter || x.category === catFilter)
      && (!q || [x.title, x.notes, x.category, ...x.checklist.map((c) => c.text)]
        .some((v) => (v || '').toLowerCase().includes(q)));
    const act = c.active.filter(match).sort(byManual); // All spans every date: your order, not time of day
    const fin = c.finished.filter(match);
    sub = t('taskCount', { n: c.active.length });
    if (!db.tasks.length) html = emptyHTML('📝', t('emptyAll'));
    else if (!act.length && !fin.length) html = emptyHTML('🔍', t('emptySearch'));
    else {
      html += sectionHTML('active', t('tasksActive'), act, 'all');
      html += sectionHTML('finished', t('finished'), fin, 'all',
        `<span class="section-action" data-clear role="button">${esc(t('clearFinished'))}</span>`);
    }
  }

  $('#viewSubtitle').textContent = sub;
  list.innerHTML = html;
  maybeShowSwipeTip();
}

function setBadge(sel, n) {
  const el = $(sel);
  el.hidden = !n;
  el.textContent = n > 99 ? '99+' : n;
}

function renderCategoryChips() {
  const cats = [...new Set(db.tasks.map((x) => x.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, locale()));
  if (catFilter && !cats.includes(catFilter)) catFilter = null;
  const box = $('#catChips');
  box.hidden = !cats.length;
  box.innerHTML = [`<button class="chip-btn${catFilter ? '' : ' active'}" data-cat="">${esc(t('allCats'))}</button>`]
    .concat(cats.map((c) => {
      const { icon, color } = roomMeta(c);
      return `<button class="chip-btn room-filter${c === catFilter ? ' active' : ''}" data-cat="${esc(c)}" style="--c:${color}">`
        + `${icon ? `${esc(icon)} ` : '<i class="dot"></i>'}${esc(c)}</button>`;
    }))
    .join('');
}

/* ================= list events ================= */

$('#list').addEventListener('click', (e) => {
  // A swipe ends with a click on the row; don't also tick it or open the editor.
  if (Date.now() - swipedAt < 400) return;
  if (view === 'house' && house.onClick(e)) return; // Home tab controls
  const mode = e.target.closest('[data-mode]');
  if (mode) {
    db.settings.upcomingMode = mode.dataset.mode;
    save();
    renderKeepFocus(`[data-mode="${mode.dataset.mode}"]`);
    return;
  }
  const wk = e.target.closest('[data-week]');
  if (wk) {
    const step = +wk.dataset.week;
    weekOffset = step === 0 ? 0 : weekOffset + step;
    renderKeepFocus(`[data-week="${step}"]`);
    return;
  }
  const jump = e.target.closest('[data-jump]');
  if (jump) {
    const sec = document.getElementById('day-' + jump.dataset.jump);
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const clear = e.target.closest('[data-clear]');
  if (clear) {
    e.stopPropagation();
    if (confirm(t('confirmClear'))) { db.tasks = db.tasks.filter((x) => !x.done); save(); render(); }
    return;
  }
  const toggle = e.target.closest('[data-toggle]');
  if (toggle) {
    const id = toggle.dataset.toggle;
    const set = new Set(db.settings.collapsed);
    set.has(id) ? set.delete(id) : set.add(id);
    db.settings.collapsed = [...set];
    save();
    toggle.parentElement.classList.toggle('collapsed');
    return;
  }
  const li = e.target.closest('.task');
  if (!li) return;
  const x = find(li.dataset.id);
  if (!x) return;
  const item = e.target.closest('.sub-item');
  if (item) { toggleChecklistItem(x, item.dataset.item); return; }
  if (e.target.closest('.cl-toggle')) {
    x.clOpen = !x.clOpen;
    save();
    renderKeepFocus(`.task[data-id="${CSS.escape(x.id)}"] .cl-toggle`);
    return;
  }
  if (e.target.closest('.check')) {
    if (li.dataset.ctx === 'proj' || li.dataset.ctx === 'hist') return; // read-only week-view rows
    if (li.dataset.ctx === 'done' || x.done) uncomplete(x);
    else complete(x, 'done');
  } else if (e.target.closest('.body')) {
    openEditor(x);
  }
});

/** Re-render the list and put keyboard focus back on the same control. */
function renderKeepFocus(sel) {
  render();
  const el = $(sel);
  if (el) el.focus();
}

let autoTimer = null; // pending auto-complete after the last checklist item was ticked
const cancelAutoComplete = () => { clearTimeout(autoTimer); autoTimer = null; };

/** Tick an item from the list. Ticking the last open item can complete the whole task. */
function toggleChecklistItem(x, itemId) {
  const c = x.checklist.find((i) => i.id === itemId);
  if (!c) return;
  c.done = !c.done;
  save();
  cancelAutoComplete();
  renderKeepFocus(`.task[data-id="${CSS.escape(x.id)}"] .sub-item[data-item="${CSS.escape(itemId)}"]`);
  if (c.done && !x.done && db.settings.autoComplete && x.checklist.every((i) => i.done)) {
    // Let the tick show for a moment before the task slides away.
    autoTimer = setTimeout(() => {
      autoTimer = null;
      // Re-check: the user may have unticked, undone, deleted or opened the editor meanwhile.
      if (dlg.open) return;
      if (db.tasks.includes(x) && !x.done && x.checklist.length && x.checklist.every((i) => i.done)) complete(x, 'done');
    }, 350);
  }
}

/* ----- swipe gestures: right = done, left = postpone ----- */

let swipe = null;   // the pointer currently down on a swipeable row
let swipedAt = 0;   // when the last swipe ended (to swallow the click that follows)

/** True while a row is actually being dragged sideways. */
const dragging = () => !!(swipe && swipe.axis === 'x' && swipe.li.isConnected);

function resetSwipe(li) {
  const row = li.querySelector('.row');
  row.style.transition = '';
  row.style.transform = '';
  li.classList.remove('swiping', 'swipe-r', 'swipe-l', 'armed');
}

/** Abort the current gesture without acting (e.g. the list is about to be rebuilt). */
function cancelSwipe() {
  if (!swipe) return;
  if (swipe.axis === 'x') {
    swipedAt = Date.now();
    if (swipe.li.isConnected) resetSwipe(swipe.li);
  }
  swipe = null;
}

$('#list').addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
  cancelSwipe(); // a leftover gesture whose pointerup never arrived must not block new ones
  if (e.target.closest('.grip')) return; // the drag handle reorders instead
  const li = e.target.closest('.task[data-swipe]');
  if (!li || li.classList.contains('leaving')) return;
  const x = find(li.dataset.id);
  if (!x) return;
  swipe = {
    li, row: li.querySelector('.row'), id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, axis: null, armed: false,
    // State at the start, to make sure the task hasn't changed by the time we act on it.
    taskId: x.id, due: x.due, hist: x.history.length,
  };
});

$('#list').addEventListener('pointermove', (e) => {
  if (!swipe || e.pointerId !== swipe.id) return;
  if (!swipe.li.isConnected) { swipe = null; return; }
  const dx = e.clientX - swipe.x;
  const dy = e.clientY - swipe.y;
  if (!swipe.axis) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; // not a gesture yet
    swipe.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
    if (swipe.axis === 'y') { swipe = null; return; } // vertical: let the page scroll
    cancelAutoComplete(); // the swipe decides now, not a pending checklist auto-complete
    try { swipe.li.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
    swipe.li.classList.add('swiping');
    swipe.row.style.transition = 'none';
  }
  swipe.dx = dx;
  swipe.row.style.transform = `translateX(${dx}px)`;
  swipe.li.classList.toggle('swipe-r', dx > 0);
  swipe.li.classList.toggle('swipe-l', dx < 0);
  const armed = Math.abs(dx) > swipeThreshold(swipe.li);
  if (armed !== swipe.armed) {
    swipe.armed = armed;
    swipe.li.classList.toggle('armed', armed);
    if (armed && navigator.vibrate) navigator.vibrate(10);
  }
});

const swipeThreshold = (li) => Math.min(110, li.offsetWidth * 0.3);

function endSwipe(e) {
  if (!swipe || e.pointerId !== swipe.id) return;
  const s = swipe;
  swipe = null;
  if (s.axis !== 'x') return;
  swipedAt = Date.now();
  if (!s.li.isConnected || s.li.classList.contains('leaving')) return; // row already gone or completing
  if (!s.armed || e.type !== 'pointerup') { resetSwipe(s.li); return; }
  // Fly the row out in the swipe direction, then act (complete/postpone animate and re-render).
  s.row.style.transition = 'transform .18s ease-out';
  s.row.style.transform = `translateX(${s.dx > 0 ? '' : '-'}${s.li.offsetWidth}px)`;
  setTimeout(() => {
    // Act only if the task is still exactly as it was when the swipe began (not completed by a
    // checklist auto-complete, undone, deleted or changed meanwhile); otherwise just redraw.
    const x = find(s.taskId);
    if (!x || x.done || x.due !== s.due || x.history.length !== s.hist) { render(); return; }
    if (s.dx > 0) complete(x, 'done'); else postpone(x);
  }, 160);
}
// On window, so a release outside the list (tab bar, header, outside the window) still ends the gesture.
window.addEventListener('pointerup', endSwipe);
window.addEventListener('pointercancel', endSwipe);

/* ----- drag to reorder (handle ⠿ or arrow keys) ----- */

let drag = null; // { li, ul, id, startY, scroll0, lastY, moved, raf }

/**
 * Save the new position of a moved row. The order is global: the task is placed right before
 * the next row of its time group (or after the previous one) in the list of all open tasks,
 * which is then renumbered — so other lists keep their relative order.
 */
function applyReorder(li) {
  const ul = li.parentElement;
  if (!ul) return false;
  const moved = find(li.dataset.id);
  const rows = [...ul.children].filter((r) => r.matches('.task'));
  const i = rows.indexOf(li);
  const tr = li.dataset.trank;
  const next = rows.slice(i + 1).find((r) => r.dataset.trank === tr);
  const prev = rows.slice(0, i).reverse().find((r) => r.dataset.trank === tr);
  if (!moved || (!next && !prev)) return false;
  const rest = db.tasks.filter((x) => !x.done && x !== moved).sort(byManual);
  const at = next ? rest.indexOf(find(next.dataset.id)) : rest.indexOf(find(prev.dataset.id)) + 1;
  if (at < 0) return false;
  rest.splice(at, 0, moved);
  rest.forEach((x, n) => { x.order = n; });
  save();
  return true;
}

/**
 * Once a manual order exists, a new task (or one whose priority changed) would otherwise sit
 * below everything. Put it where priority says: before the first task with a lower priority.
 */
function placeByPriority(x) {
  if (x.done) return;
  const rest = db.tasks.filter((y) => !y.done && y !== x).sort(byManual);
  if (!rest.some((y) => y.order !== undefined)) { delete x.order; return; } // plain priority sort applies
  const at = rest.findIndex((y) => y.priority < x.priority);
  rest.splice(at < 0 ? rest.length : at, 0, x);
  rest.forEach((y, n) => { y.order = n; });
}

/** Neighbouring row in the same time group, or null. */
function sameGroupSibling(li, dir) {
  const s = dir < 0 ? li.previousElementSibling : li.nextElementSibling;
  return s && s.matches('.task') && s.dataset.trank === li.dataset.trank ? s : null;
}

/** Move the dragged row past neighbours whose middle it has crossed, keeping it under the finger. */
function positionDrag() {
  const d = drag;
  if (!d || !d.li.isConnected) return;
  for (let guard = 0; guard < 50; guard++) {
    const dy = d.lastY - d.startY + (window.scrollY - d.scroll0);
    d.li.style.transform = `translateY(${dy}px)`;
    const r = d.li.getBoundingClientRect();
    const mid = r.top + r.height / 2;
    const next = sameGroupSibling(d.li, 1);
    const prev = sameGroupSibling(d.li, -1);
    let target = null;
    if (next) { const nr = next.getBoundingClientRect(); if (mid > nr.top + nr.height / 2) target = () => d.ul.insertBefore(d.li, next.nextElementSibling); }
    if (!target && prev) { const pr = prev.getBoundingClientRect(); if (mid < pr.top + pr.height / 2) target = () => d.ul.insertBefore(d.li, prev); }
    if (!target) return;
    const before = d.li.offsetTop;
    target();
    d.startY += d.li.offsetTop - before; // the row's layout moved; shift the origin so it stays put
    d.moved = true;
  }
}

/** Scroll the page while the dragged row is held near the top or bottom edge. */
function autoScroll() {
  if (!drag) return;
  const edge = 80;
  const bottom = window.innerHeight - 72 - edge; // above the tab bar
  // Only once the finger has really moved, and only towards the edge it is heading to —
  // otherwise just pressing a handle near the bottom would scroll and move the task.
  const travel = drag.lastY - drag.y0;
  const step = Math.abs(travel) < 8 ? 0
    : drag.lastY < edge && travel < 0 ? -10
      : drag.lastY > bottom && travel > 0 ? 10 : 0;
  if (step) { window.scrollBy(0, step); positionDrag(); }
  drag.raf = requestAnimationFrame(autoScroll);
}

function cancelDrag() {
  if (!drag) return;
  cancelAnimationFrame(drag.raf);
  if (drag.li.isConnected) { drag.li.style.transform = ''; drag.li.classList.remove('dragging'); }
  drag = null;
}

$('#list').addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('.grip');
  if (!grip || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault(); // no text selection / focus jump while dragging
  cancelDrag();
  const li = grip.closest('.task');
  drag = {
    li, ul: li.parentElement, id: e.pointerId, y0: e.clientY, startY: e.clientY, lastY: e.clientY,
    scroll0: window.scrollY, moved: false, raf: 0,
  };
  try { grip.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
  li.classList.add('dragging');
  if (navigator.vibrate) navigator.vibrate(8);
  drag.raf = requestAnimationFrame(autoScroll);
});

// On window: moving the row in the DOM drops pointer capture, and the finger may pass over
// the header or tab bar — the drag must keep following it there.
window.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  drag.lastY = e.clientY;
  positionDrag();
});

function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  cancelDrag();
  if (!d.moved || !d.li.isConnected) return;
  if (e.type === 'pointerup') applyReorder(d.li);
  render(); // redraw from the saved order (or restore it if the drag was cancelled)
}
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);

// Keyboard: arrow keys on the handle move the task up/down within its time group.
$('#list').addEventListener('keydown', (e) => {
  const grip = e.target.closest('.grip');
  if (!grip || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault();
  const li = grip.closest('.task');
  const sib = sameGroupSibling(li, e.key === 'ArrowUp' ? -1 : 1);
  if (!sib) return;
  li.parentElement.insertBefore(li, e.key === 'ArrowUp' ? sib : sib.nextElementSibling);
  applyReorder(li);
  renderKeepFocus(`.task[data-id="${CSS.escape(li.dataset.id)}"][data-ctx="${li.dataset.ctx}"] .grip`);
});

/** One-time hint so the gesture can be discovered. */
function maybeShowSwipeTip() {
  if (db.settings.swipeTipShown || !db.settings.swipe || !$('.task[data-swipe]')) return;
  setTimeout(() => {
    // Never push away another message (e.g. one with an Undo button); try again on a later render.
    if (db.settings.swipeTipShown || !$('#toast').hidden || dlg.open) return;
    db.settings.swipeTipShown = true;
    save();
    toast(t('swipeTip'), null, 7000);
  }, 800);
}

$('#list').addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.t-main')) {
    e.preventDefault();
    const x = find(e.target.closest('.task').dataset.id);
    if (x) openEditor(x);
  }
});

$('#tabbar').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (!b) return;
  view = b.dataset.view;
  render();
  window.scrollTo({ top: 0 });
});

$('#searchInput').addEventListener('input', (e) => { search = e.target.value; render(); });
$('#catChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  catFilter = b.dataset.cat || null;
  render();
});

/* ================= editor ================= */

const dlg = $('#taskDialog');
const F = {
  title: $('#fTitle'), category: $('#fCategory'), priority: $('#fPriority'), preset: $('#fPreset'),
  start: $('#fStart'), every: $('#fEvery'), unit: $('#fUnit'), fromDone: $('#fFromDone'),
  endType: $('#fEndType'), endDate: $('#fEndDate'), endCount: $('#fEndCount'),
  due: $('#fDue'), notes: $('#fNotes'), time: $('#fTime'), timeExact: $('#fTimeExact'),
};
let editing = null;
let weekdays = new Set();
let draft = []; // working copy of the checklist while the editor is open

/* ----- checklist editor ----- */

function renderDraft() {
  $('#clList').innerHTML = draft.map((c, i) => `<li data-i="${i}">
      <input type="checkbox" class="cl-done"${c.done ? ' checked' : ''} aria-label="${esc(t('markDone'))}">
      <input class="cl-text" value="${esc(c.text)}" maxlength="200" enterkeyhint="next" aria-label="${esc(t('checklist'))} ${i + 1}">
      <button type="button" class="cl-btn cl-up" aria-label="${esc(t('moveUp'))}"${i === 0 ? ' disabled' : ''}>↑</button>
      <button type="button" class="cl-btn cl-del" aria-label="${esc(t('removeItem'))}">×</button>
    </li>`).join('');
  updateChecklistHint();
}

function updateChecklistHint() {
  $('#clHint').hidden = !(draft.length && F.preset.value !== 'once');
}

/** Add one item per line; strips list markers like "- ", "• " or "[ ]" from pasted lists. */
function addDraftItems(text) {
  const lines = String(text).split(/\r?\n/)
    .map((s) => s.trim().replace(/^(?:(?:[-*•]|\[[ xX]?\])\s*)+/, '').trim())
    .filter(Boolean);
  for (const line of lines) draft.push({ id: uid(), text: line.slice(0, 200), done: false });
  return lines.length;
}

function addFromInput() {
  const input = $('#clNew');
  if (addDraftItems(input.value)) renderDraft();
  input.value = '';
  input.focus();
}

$('#clNew').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); addFromInput(); }
});
$('#clNew').addEventListener('paste', (e) => {
  const text = (e.clipboardData || window.clipboardData).getData('text');
  if (/\n/.test(text)) { e.preventDefault(); addDraftItems(text); renderDraft(); $('#clNew').focus(); }
});
$('#clAddBtn').addEventListener('click', addFromInput);

$('#clList').addEventListener('input', (e) => {
  const li = e.target.closest('li');
  if (li && e.target.matches('.cl-text')) draft[+li.dataset.i].text = e.target.value;
});
$('#clList').addEventListener('change', (e) => {
  const li = e.target.closest('li');
  if (li && e.target.matches('.cl-done')) draft[+li.dataset.i].done = e.target.checked;
});
$('#clList').addEventListener('click', (e) => {
  const li = e.target.closest('li');
  if (!li) return;
  const i = +li.dataset.i;
  if (e.target.closest('.cl-del')) {
    draft.splice(i, 1);
    renderDraft();
    // Keep keyboard focus nearby: the item that moved into this spot, or the add field.
    const next = $(`#clList li[data-i="${Math.min(i, draft.length - 1)}"] .cl-text`);
    (next || $('#clNew')).focus();
  } else if (e.target.closest('.cl-up') && i > 0) {
    [draft[i - 1], draft[i]] = [draft[i], draft[i - 1]];
    renderDraft();
    // Follow the moved item so repeated presses keep moving it up.
    $(`#clList li[data-i="${i - 1}"] ${i - 1 === 0 ? '.cl-text' : '.cl-up'}`).focus();
  }
});
$('#clList').addEventListener('keydown', (e) => {
  // Enter in an item jumps to the "add item" field instead of submitting the form.
  if (e.key === 'Enter' && e.target.matches('.cl-text')) { e.preventDefault(); $('#clNew').focus(); }
});

function buildWeekdayButtons() {
  $('#weekBox').innerHTML = [1, 2, 3, 4, 5, 6, 7]
    .map((d) => `<button type="button" data-wd="${d}" aria-pressed="false">${esc(fmt.wdShort(d).replace(/\.$/, ''))}</button>`)
    .join('');
  syncWeekdayButtons();
}

function syncWeekdayButtons() {
  $$('#weekBox button').forEach((b) => {
    const on = weekdays.has(+b.dataset.wd);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
}

const monthMode = () => ($('input[name="monthMode"]:checked') || {}).value || 'day';
const setMonthMode = (v) => { const r = $(`input[name="monthMode"][value="${v}"]`); if (r) r.checked = true; };

function readRepeat() {
  if (F.preset.value === 'once') return null;
  const unit = F.unit.value;
  const r = {
    unit,
    every: Math.min(999, Math.max(1, parseInt(F.every.value, 10) || 1)),
    fromDone: F.fromDone.checked,
    endType: F.endType.value,
  };
  if (unit === 'week') r.weekdays = [...weekdays].sort();
  if (unit === 'month') r.monthMode = monthMode();
  if (r.endType === 'date') r.endDate = F.endDate.value || null;
  if (r.endType === 'count') r.endCount = Math.max(1, parseInt(F.endCount.value, 10) || 1);
  return r;
}

const PRESETS = {
  daily: { unit: 'day', every: 1 },
  weekdays: { unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5] },
  weekends: { unit: 'week', every: 1, weekdays: [6, 7] },
  weekly: { unit: 'week', every: 1, weekdays: 'start' },
  biweekly: { unit: 'week', every: 2, weekdays: 'start' },
  monthly: { unit: 'month', every: 1, monthMode: 'day' },
  quarterly: { unit: 'month', every: 3, monthMode: 'day' },
  halfyearly: { unit: 'month', every: 6, monthMode: 'day' },
  yearly: { unit: 'year', every: 1 },
};

function detectPreset(r, start) {
  if (!r) return 'once';
  if (r.fromDone) return 'custom';
  const wdStart = start ? S.isoWeekday(start) : null;
  for (const [name, p] of Object.entries(PRESETS)) {
    if (p.unit !== r.unit || p.every !== r.every) continue;
    if (p.unit === 'week') {
      const want = p.weekdays === 'start' ? [wdStart] : p.weekdays;
      if ((r.weekdays || []).join() !== want.join()) continue;
    }
    if (p.unit === 'month' && r.monthMode !== p.monthMode) continue;
    return name;
  }
  return 'custom';
}

function applyPreset(name) {
  if (name === 'once' || name === 'custom') return;
  if (!F.start.value) F.start.value = today;
  const p = PRESETS[name];
  F.unit.value = p.unit;
  F.every.value = p.every;
  F.fromDone.checked = false;
  if (p.unit === 'week') weekdays = new Set(p.weekdays === 'start' ? [S.isoWeekday(F.start.value)] : p.weekdays);
  if (p.unit === 'month') setMonthMode(p.monthMode);
}

function updateFormUI() {
  const once = F.preset.value === 'once';
  const start = F.start.value;
  $('#recurBox').hidden = once;
  $('#fStartHint').hidden = !once;
  $('#fStartLabel').textContent = t(once ? 'date' : (F.fromDone.checked ? 'firstTime' : 'startsOn'));
  F.start.required = !once;
  updateChecklistHint();

  if (once) return;
  if (!start) F.start.value = today;
  const s = F.start.value;
  const every = parseInt(F.every.value, 10) || 1;
  [...F.unit.options].forEach((o) => { o.textContent = t('unit_' + o.value, { n: every }); });

  const unit = F.unit.value;
  const fromDone = F.fromDone.checked;
  $('#weekBox').hidden = unit !== 'week' || fromDone;
  $('#monthBox').hidden = unit !== 'month' || fromDone;
  $('#recurBox').classList.toggle('from-done', fromDone);
  syncWeekdayButtons();

  // Month options depend on the start date.
  const d = S.parse(s);
  const wd = fmt.wdLong(S.isoWeekday(s));
  const nth = S.nthOfMonth(s);
  $('#mmDay').textContent = t('mmDay', { n: lang === 'de' ? d.getDate() : ordinal(lang, d.getDate()) });
  $('#mmNth').textContent = t('mmNth', { nth: ordinal(lang, nth), wd });
  $('#mmLastWd').textContent = t('mmLastWd', { wd });
  $('#mmLast').textContent = t('mmLast');
  const nthOk = nth <= 4;
  const lastWdOk = S.isLastWeekdayOfMonth(s);
  $('#mmNth').parentElement.hidden = !nthOk;
  $('#mmLastWdWrap').hidden = !lastWdOk;
  if (monthMode() === 'nth' && !nthOk) setMonthMode('lastwd');
  if (monthMode() === 'lastwd' && !lastWdOk) setMonthMode(nthOk ? 'nth' : 'day');

  F.endDate.hidden = F.endType.value !== 'date';
  F.endCount.hidden = F.endType.value !== 'count';

  // Live summary: "Every 2 weeks on Mon · first: Fri 4 Dec"
  const probe = { start: s, repeat: readRepeat(), count: editing ? editing.count : 0 };
  let summary = describe(probe);
  // For new tasks show when it will first be due (existing tasks have the "Next due" field).
  const noDays = probe.repeat.unit === 'week' && !probe.repeat.fromDone && !probe.repeat.weekdays.length;
  const first = editing || noDays ? null : S.initialDue(probe);
  if (first) summary += ` → ${fmt.dateWd(first)}`;
  $('#recurSummary').textContent = summary;
}

function openEditor(x = null) {
  cancelAutoComplete(); // never complete a task behind the open editor
  editing = x;
  const r = x && x.repeat;
  $('#taskDialogTitle').textContent = t(x ? 'editTask' : 'newTask');
  F.title.value = x ? x.title : '';
  F.title.classList.remove('invalid');
  // New task: preset the room selected in the Home tab, or the room filtered in All.
  F.category.value = x ? x.category || '' : ((view === 'house' && house.selectedCat()) || catFilter || '');
  F.priority.value = String(x ? x.priority : 1);
  F.notes.value = x ? x.notes || '' : '';
  const tm = x ? x.time : null;
  F.time.value = !tm ? '' : (tm in TIME_SLOTS ? tm : 'exact');
  F.timeExact.value = tm && EXACT_TIME.test(tm) ? tm : '';
  updateTimeUI();
  F.start.value = x ? x.start || '' : (view === 'upcoming' ? S.addDays(today, 1) : today);

  const s = F.start.value || today;
  F.every.value = r ? r.every : 1;
  F.unit.value = r ? r.unit : 'week';
  weekdays = new Set(r && r.weekdays ? r.weekdays : [S.isoWeekday(s)]);
  setMonthMode(r && r.monthMode ? r.monthMode : 'day');
  F.fromDone.checked = !!(r && r.fromDone);
  F.endType.value = r ? r.endType || 'never' : 'never';
  F.endDate.value = r && r.endDate ? r.endDate : '';
  F.endCount.value = r && r.endCount ? r.endCount : 10;
  F.preset.value = detectPreset(r, x && x.start);
  draft = clone(x ? x.checklist : []);
  $('#clNew').value = '';
  renderDraft();

  const active = x && !x.done;
  $('#quickActions').hidden = !active;
  $('#quickActions [data-action="skip"]').hidden = !(x && x.repeat);
  // "Tomorrow" for tasks due today or earlier, "+1 day" for tasks already planned later.
  $('#qaPostponeLabel').textContent = t(active && postponeTarget(x) !== S.addDays(today, 1) ? 'plusOneDay' : 'postpone');
  $('#fDueWrap').hidden = !(active && x.repeat);
  F.due.value = x && x.due ? x.due : '';
  $('#deleteBtn').hidden = !x;

  const hist = x ? x.history.slice(0, 15) : [];
  $('#historyBox').hidden = !hist.length;
  $('#historyList').innerHTML = hist
    .map((h) => `<li><span>${esc(fmt.dateWd(h.date))}</span><span>${esc(t(h.action === 'skip' ? 'hSkip' : 'hDone'))}</span></li>`)
    .join('');

  renderCatPicks();

  updateFormUI();
  dlg.showModal();
  dlg.querySelector('.sheet-body').scrollTop = 0;
  if (!x) setTimeout(() => F.title.focus(), 60);
}

/** Pattern without end conditions — used to see if the schedule itself changed. */
const patternKey = (r, start) => (r ? JSON.stringify([start, r.unit, r.every, r.weekdays, r.monthMode, r.fromDone]) : 'once:' + start);

function saveEditor() {
  const title = F.title.value.trim();
  if (!title) { F.title.classList.add('invalid'); F.title.focus(); toast(t('needTitle')); return; }
  const repeat = readRepeat();
  const start = F.start.value || null;
  if (repeat && !start) { toast(t('needDate')); return; }
  if (repeat && repeat.unit === 'week' && !repeat.fromDone && !repeat.weekdays.length) { toast(t('needWeekday')); return; }

  // Text still sitting in the "add item" field counts too — it's easy to forget pressing Enter.
  addDraftItems($('#clNew').value);
  $('#clNew').value = '';
  const checklist = draft
    .map((c) => ({ id: c.id, text: c.text.trim().slice(0, 200), done: !!c.done }))
    .filter((c) => c.text);

  const isNew = !editing;
  const x = editing || { id: uid(), created: today, history: [], count: 0 };
  const oldPattern = isNew ? null : patternKey(x.repeat, x.start);
  const oldDue = x.due || '';
  const oldPriority = x.priority;

  Object.assign(x, {
    title,
    category: F.category.value.trim(),
    priority: parseInt(F.priority.value, 10),
    notes: F.notes.value.trim(),
    time: readTime(),
    checklist,
    repeat,
    start,
  });

  if (isNew) {
    x.due = S.initialDue(x);
  } else if (!x.done) {
    if (!repeat) {
      x.due = start;
    } else if (patternKey(repeat, start) !== oldPattern) {
      if (repeat.fromDone) {
        x.due = x.lastDone ? S.maxKey(S.addUnit(x.lastDone, repeat.unit, repeat.every), start) : start;
      } else if (!(x.due && S.occurs(x, x.due))) {
        x.due = S.occurrenceFrom(x, S.maxKey(start, today));
      }
    }
    // A manually changed "next due" date wins.
    if (repeat && F.due.value && F.due.value !== oldDue) x.due = F.due.value;
  }

  if (repeat && !x.due) finish(x); // schedule has no future dates (e.g. end date in the past)
  if (isNew) db.tasks.push(x);
  if (isNew || x.priority !== oldPriority) placeByPriority(x);
  save();
  dlg.close();
  render();
  if (isNew && x.due && x.due > today) toast(`${t('toastSaved')} · ${t('dueRel', { d: rel(x.due) })}`);
}

$('#taskForm').addEventListener('submit', (e) => { e.preventDefault(); saveEditor(); });
F.title.addEventListener('input', () => F.title.classList.remove('invalid'));

/* ----- room picker in the editor ----- */

/** Tappable room chips under the category field; the current one is highlighted. */
function renderCatPicks() {
  const cur = F.category.value.trim();
  const rooms = allRooms();
  $('#catPicks').hidden = !rooms.length;
  $('#catPicks').innerHTML = rooms.map((name) => {
    const { icon, color } = roomMeta(name);
    const on = name === cur;
    return `<button type="button" class="chip-btn room-pick${on ? ' active' : ''}" data-pick="${esc(name)}" aria-pressed="${on}"
      style="--c:${color}">${icon ? `${esc(icon)} ` : '<i class="dot"></i>'}${esc(name)}</button>`;
  }).join('');
}

$('#catPicks').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pick]');
  if (!b) return;
  // Tapping the selected room again clears it.
  F.category.value = F.category.value.trim() === b.dataset.pick ? '' : b.dataset.pick;
  renderCatPicks();
  const again = $(`#catPicks [data-pick="${CSS.escape(b.dataset.pick)}"]`); // keep keyboard focus
  if (again) again.focus();
});
F.category.addEventListener('input', renderCatPicks);

/* ----- time of day in the editor ----- */
function updateTimeUI() {
  $('#fTimeExactWrap').hidden = F.time.value !== 'exact';
}
/** null, a slot name, or 'HH:MM' ("Exact time" without a time counts as none). */
const readTime = () => (F.time.value === 'exact' ? validTime(F.timeExact.value) : validTime(F.time.value));

F.time.addEventListener('change', () => {
  updateTimeUI();
  if (F.time.value === 'exact') {
    if (!F.timeExact.value) F.timeExact.value = '09:00';
    F.timeExact.focus();
  }
});

F.preset.addEventListener('change', () => { applyPreset(F.preset.value); updateFormUI(); });

const syncPreset = () => {
  if (F.preset.value !== 'once') F.preset.value = detectPreset(readRepeat(), F.start.value);
  updateFormUI();
};
[F.every, F.unit, F.fromDone, F.endType, F.endDate, F.endCount].forEach((el) => {
  el.addEventListener('input', syncPreset);
  el.addEventListener('change', syncPreset);
});
$('#monthBox').addEventListener('change', syncPreset);
F.start.addEventListener('change', () => {
  // "Weekly" follows the weekday of the chosen start date.
  if (['weekly', 'biweekly'].includes(F.preset.value) && F.start.value) weekdays = new Set([S.isoWeekday(F.start.value)]);
  syncPreset();
});
$('#weekBox').addEventListener('click', (e) => {
  const b = e.target.closest('[data-wd]');
  if (!b) return;
  const d = +b.dataset.wd;
  weekdays.has(d) ? weekdays.delete(d) : weekdays.add(d);
  syncPreset();
});

$('#quickActions').addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (!b || !editing) return;
  const x = editing;
  dlg.close();
  if (b.dataset.action === 'postpone') postpone(x);
  else complete(x, b.dataset.action);
});

$('#deleteBtn').addEventListener('click', () => {
  if (editing && removeTask(editing)) dlg.close();
});

$('#addBtn').addEventListener('click', () => openEditor(null));

// Close buttons and backdrop taps for both sheets.
$$('dialog').forEach((d) => {
  d.addEventListener('click', (e) => {
    if (e.target === d || e.target.closest('[data-close]')) d.close();
  });
});

/* ================= settings ================= */

const sdlg = $('#settingsDialog');
$('#settingsBtn').addEventListener('click', () => {
  $('#sLang').value = db.settings.lang;
  $('#sTheme').value = db.settings.theme;
  $('#sOverdueInToday').checked = db.settings.overdueInToday;
  $('#sAutoComplete').checked = db.settings.autoComplete;
  $('#sSwipe').checked = db.settings.swipe;
  sdlg.showModal();
});
$('#sLang').addEventListener('change', (e) => { db.settings.lang = e.target.value; save(); applyLanguage(); render(); });
$('#sTheme').addEventListener('change', (e) => { db.settings.theme = e.target.value; save(); applyTheme(); });
$('#sOverdueInToday').addEventListener('change', (e) => { db.settings.overdueInToday = e.target.checked; save(); render(); });
$('#sAutoComplete').addEventListener('change', (e) => { db.settings.autoComplete = e.target.checked; save(); });
$('#sSwipe').addEventListener('change', (e) => { db.settings.swipe = e.target.checked; save(); render(); });

/* ================= rooms manager ================= */

const rdlg = $('#roomsDialog');
const ROOM_ICONS = ['🍳', '🛁', '🚿', '🛋️', '🛏️', '🧺', '🧹', '🧽', '🪴', '🌱', '🚗', '💼',
  '🛒', '🐾', '🗑️', '🍽️', '👕', '🧸', '🏠', '🔧', '💊', '📚', '💰', '🎂'];
let openRoom = null; // name of the room whose editor is expanded

function renderRooms() {
  const rooms = allRooms();
  const counts = {};
  for (const x of db.tasks) if (x.category) counts[x.category] = (counts[x.category] || 0) + 1;
  $('#noRooms').hidden = rooms.length > 0;
  $('#roomList').innerHTML = rooms.map((name) => {
    const { icon, color } = roomMeta(name);
    const open = name === openRoom;
    const editor = !open ? '' : `<div class="room-edit">
        <label class="field"><span>${esc(t('roomName'))}</span>
          <input class="room-rename" value="${esc(name)}" maxlength="40" autocomplete="off" enterkeyhint="done"></label>
        <div class="field"><span>${esc(t('icon'))}</span>
          <div class="emoji-grid">
            <button type="button" class="emoji${!icon ? ' on' : ''}" data-icon="" aria-label="${esc(t('noIcon'))}">∅</button>
            ${ROOM_ICONS.map((ic) => `<button type="button" class="emoji${ic === icon ? ' on' : ''}" data-icon="${ic}" aria-pressed="${ic === icon}">${ic}</button>`).join('')}
          </div>
          <input class="room-emoji" maxlength="32" placeholder="${esc(t('customIcon'))}" aria-label="${esc(t('customIcon'))}"
            value="${ROOM_ICONS.includes(icon) ? '' : esc(icon)}" autocomplete="off">
        </div>
        <div class="field"><span>${esc(t('colour'))}</span>
          <div class="swatches">${PALETTE.map((c) => `<button type="button" class="swatch${c === color ? ' on' : ''}" data-color="${c}"
            style="--c:${c}" aria-label="${esc(t('colour'))} ${PALETTE.indexOf(c) + 1}" aria-pressed="${c === color}"></button>`).join('')}</div>
        </div>
        <button type="button" class="danger-btn" data-delete-room>${esc(t('deleteRoom'))}</button>
      </div>`;
    return `<li class="room${open ? ' open' : ''}" data-room="${esc(name)}">
      <button type="button" class="room-head" data-toggle-room aria-expanded="${open}">
        <span class="room-icon" style="--c:${color}">${icon ? esc(icon) : ''}</span>
        <span class="room-name">${esc(name)}</span>
        <span class="room-count">${esc(t('roomTasks', { n: counts[name] || 0 }))}</span>
        <span class="caret">${open ? '▴' : '▾'}</span>
      </button>
      ${editor}
    </li>`;
  }).join('');
}

/**
 * Update one room row in place (instead of rebuilding the list), so a tap that is already
 * under way — e.g. on a colour right after editing the name — still lands, and focus stays.
 */
function patchRoomRow(li, name) {
  const { icon, color } = roomMeta(name);
  li.dataset.room = name;
  li.querySelector('.room-name').textContent = name;
  const badge = li.querySelector('.room-icon');
  badge.textContent = icon;
  badge.style.setProperty('--c', color);
  li.querySelectorAll('.emoji').forEach((b) => {
    const on = b.dataset.icon === icon;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
  li.querySelectorAll('.swatch').forEach((b) => {
    const on = b.dataset.color === color;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
  const custom = li.querySelector('.room-emoji');
  if (custom && document.activeElement !== custom) custom.value = ROOM_ICONS.includes(icon) ? '' : icon;
}

const roomRow = (name) => [...$$('#roomList .room')].find((r) => r.dataset.room === name);

/** Save a change to a room's look and refresh everything that shows it. */
function setRoomMeta(name, patch) {
  db.rooms[name] = Object.assign({}, db.rooms[name], patch);
  save();
  const li = roomRow(name);
  if (li) patchRoomRow(li, name); else renderRooms();
  render();
}

/** Rename a room everywhere (tasks, looks, Home plan). Returns the new name, or null if nothing changed. */
function renameRoom(from, to) {
  to = String(to || '').trim().slice(0, 40);
  if (!to || to === from) return null;
  if (house.stairConflict(from, to)) { // staircases always stay separate
    alert(t('stairsSeparate'));
    renderRooms();
    return null;
  }
  const exists = allRooms().includes(to);
  if (exists && !confirm(t('confirmMergeRoom', { r: to }))) { renderRooms(); return null; }
  for (const x of db.tasks) if (x.category === from) x.category = to;
  house.renameCat(from, to);
  if (!exists) {
    // Keep the room looking the same, even if its colour/icon were automatic (they depend on the name).
    const m = roomMeta(from);
    db.rooms[to] = { icon: m.icon, color: m.color };
  } // when merging, the existing room's looks win
  delete db.rooms[from];
  if (catFilter === from) catFilter = to;
  openRoom = to;
  save();
  const li = roomRow(from);
  if (!exists && li) patchRoomRow(li, to); else renderRooms(); // a merge removes a row
  render();
  return to;
}

function deleteRoom(name) {
  const n = db.tasks.filter((x) => x.category === name).length;
  if (!confirm(t('confirmDeleteRoom', { r: name, n }))) return;
  for (const x of db.tasks) if (x.category === name) x.category = '';
  house.removeCat(name);
  delete db.rooms[name];
  if (catFilter === name) catFilter = null;
  openRoom = null;
  save();
  renderRooms();
  render();
}

function addRoom() {
  const input = $('#newRoom');
  const name = input.value.trim().slice(0, 40);
  input.value = '';
  if (!name) return;
  if (!db.rooms[name]) db.rooms[name] = {};
  openRoom = name;
  save();
  renderRooms();
  render();
  const row = roomRow(name);
  if (row) row.scrollIntoView({ block: 'nearest' });
}

const roomOf = (el) => el.closest('.room').dataset.room;

$('#roomList').addEventListener('click', (e) => {
  const li = e.target.closest('.room');
  if (!li) return;
  const name = roomOf(li);
  if (e.target.closest('[data-toggle-room]')) {
    openRoom = openRoom === name ? null : name;
    renderRooms();
    const row = roomRow(name);
    if (row) row.querySelector('.room-head').focus();
    return;
  }
  const ic = e.target.closest('[data-icon]');
  if (ic) { setRoomMeta(name, { icon: ic.dataset.icon }); return; }
  const sw = e.target.closest('[data-color]');
  if (sw) { setRoomMeta(name, { color: sw.dataset.color }); return; }
  if (e.target.closest('[data-delete-room]')) deleteRoom(name);
});
$('#roomList').addEventListener('change', (e) => {
  const li = e.target.closest('.room');
  if (!li) return;
  const name = roomOf(li);
  if (e.target.matches('.room-rename')) renameRoom(name, e.target.value);
  else if (e.target.matches('.room-emoji')) {
    setRoomMeta(name, { icon: firstGrapheme(e.target.value) });
  }
});
$('#roomList').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('.room-rename, .room-emoji')) { e.preventDefault(); e.target.blur(); }
});
$('#newRoom').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addRoom(); } });
$('#addRoomBtn').addEventListener('click', addRoom);
$('#roomsBtn').addEventListener('click', () => {
  openRoom = null;
  renderRooms();
  rdlg.showModal();
});

$('#exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `todo-backup-${today}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#importBtn').addEventListener('click', () => $('#importFile').click());
$('#importFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    const hasHouse = !!(raw && typeof raw === 'object' && raw.house);
    const data = normalize(raw);
    if (!confirm(t('importConfirm', { n: data.tasks.length }))) return;
    db.tasks = data.tasks;
    db.rooms = data.rooms; // room icons/colours come with the backup (older backups: none)
    if (hasHouse) db.house = data.house; // older backups have no floor plan: keep the current one
    save();
    render();
    sdlg.close();
    toast(t('importOk', { n: data.tasks.length }));
  } catch (err) {
    toast(t('importFail'));
  }
});
$('#wipeBtn').addEventListener('click', () => {
  if (!confirm(t('wipeConfirm'))) return;
  db.tasks = [];
  db.rooms = {};
  db.house = emptyHouse();
  save();
  render();
  sdlg.close();
});

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('#installBtn').hidden = false;
});
$('#installBtn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $('#installBtn').hidden = true;
});

/* ================= Home tab (3D house) ================= */

const house = createHouse({
  db: () => db,
  save,
  render,
  t,
  esc,
  roomMeta,
  allRooms,
  rel,
  today: () => today,
  itemHTML,
  byDue,
  toast,
  openEditor: () => openEditor(null),
  renameRoom,
});

/* ================= startup ================= */

$('#appVersion').textContent = VERSION;
applyTheme();
applyLanguage();
house.init(); // give older, unnamed staircases their own name (needs the language)
render();

// Re-render when the day changes (app left open overnight or resumed from background),
// or when an exact time on an open task due today has just passed (it turns orange).
let lastMinute = nowMinutes();
const checkDay = () => {
  if (dragging() || drag || house.isDragging()) return; // don't rebuild under a finger; check again next tick
  const m = nowMinutes();
  // Same boundary as itemHTML: a time counts as passed from the minute after it (rank < now).
  const timePassed = db.tasks.some((x) => !x.done && x.due === today && x.time
    && EXACT_TIME.test(x.time) && timeRank(x) >= lastMinute && timeRank(x) < m);
  lastMinute = m;
  if (S.todayKey() !== today || timePassed) render();
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
setInterval(checkDay, 60 * 1000);

// Keep data on the device even under storage pressure.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Expose for debugging in the console.
window.todo = { db: () => db, S };
