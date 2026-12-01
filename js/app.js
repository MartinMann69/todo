import * as S from './schedule.js';
import { STR, detectLang, ordinal, describeRepeat } from './i18n.js';

const VERSION = '1.1.0';
const KEY = 'todo.v1';
const DEFAULT_SETTINGS = { lang: 'auto', theme: 'auto', overdueInToday: true, autoComplete: true, collapsed: ['finished'] };

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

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
  }
  return d;
}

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
function toast(msg, undo) {
  const el = $('#toast');
  $('#toastMsg').textContent = msg;
  const btn = $('#toastUndo');
  btn.hidden = !undo;
  btn.onclick = () => { el.hidden = true; undo(); };
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 6000 : 3000);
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

function postpone(x) {
  const undo = withUndo(x, () => { x.due = S.addDays(today, 1); });
  animateOut(x.id, () => { render(); toast(t('toastPostponed'), undo); });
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
  const li = $(`.task[data-id="${CSS.escape(id)}"]`);
  if (!li) { done(); return; }
  li.classList.add('leaving');
  setTimeout(done, 220);
}

/* ================= rendering ================= */

const byPrioTitle = (a, b) => b.priority - a.priority || a.title.localeCompare(b.title, locale());
const byDue = (a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || byPrioTitle(a, b);

function classify() {
  const active = db.tasks.filter((x) => !x.done);
  return {
    overdue: active.filter((x) => x.due && x.due < today).sort(byDue),
    today: active.filter((x) => x.due === today).sort(byPrioTitle),
    anytime: active.filter((x) => !x.due).sort(byPrioTitle),
    upcoming: active.filter((x) => x.due && x.due > today).sort(byDue),
    doneToday: db.tasks.filter((x) => x.history[0] && x.history[0].date === today && x.history[0].action === 'done')
      .sort(byPrioTitle),
    active,
    finished: db.tasks.filter((x) => x.done).sort((a, b) => (b.doneDate || '').localeCompare(a.doneDate || '')),
  };
}

function itemHTML(x, ctx) {
  const cls = ['task', 'prio-' + x.priority];
  const isOver = x.due && x.due < today && !x.done;
  if (isOver) cls.push('overdue');
  const checked = ctx === 'done' || x.done;
  if (checked) cls.push('is-done');

  const meta = [];
  if (x.category) meta.push(`<span class="cat">${esc(x.category)}</span>`);

  if (ctx === 'done') {
    if (x.repeat && !x.done && x.due) meta.push(`<span>${esc(t('dueRel', { d: rel(x.due) }))}</span>`);
  } else if (x.done) {
    meta.push(`<span>${esc(t('doneOn', { d: fmt.date(x.doneDate || today) }))}</span>`);
  } else if (isOver) {
    const n = S.diffDays(x.due, today);
    let s = t('daysOverdue', { n });
    const missed = S.missedCount(x, today);
    if (missed > 1) s += ' · ' + t('missed', { n: missed });
    meta.push(`<span class="late">${esc(s)}</span>`);
  } else if (ctx === 'all') {
    if (x.due) meta.push(`<span class="${x.due === today ? 'soon' : ''}">${esc(t('dueRel', { d: rel(x.due) }))}</span>`);
    else meta.push(`<span>${esc(t('noDate'))}</span>`);
  }

  if (x.repeat) meta.push(`<span>↻ ${esc(describe(x))}</span>`);
  if (x.repeat && x.lastDone && ctx !== 'done') meta.push(`<span>${esc(t('lastDone', { d: rel(x.lastDone) }))}</span>`);

  // Checklist: progress chip that expands the items inline (not for "Done today",
  // where a repeating task's checklist has already been reset for next time).
  const cl = x.checklist;
  let sub = '';
  if (cl.length && ctx !== 'done') {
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

  return `<li class="${cls.join(' ')}" data-id="${esc(x.id)}" data-ctx="${ctx}">
    <button class="check" aria-label="${esc(t(checked ? 'undo' : 'markDone'))}"></button>
    <div class="body">
      <div class="t-main" role="button" tabindex="0">
        <div class="t-title">${flag}${esc(x.title)}</div>
        ${note}
      </div>
      ${meta.length ? `<div class="t-meta">${meta.join('')}</div>` : ''}
      ${sub}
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

function render() {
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
  } else if (view === 'overdue') {
    sub = c.overdue.length ? t('overdueCount', { n: c.overdue.length }) : '';
    html = c.overdue.length ? groupedByDate(c.overdue, 'overdue') : emptyHTML('👌', t('emptyOverdue'));
  } else if (view === 'upcoming') {
    sub = c.upcoming.length ? t('plannedCount', { n: c.upcoming.length }) : '';
    html = c.upcoming.length ? groupedByDate(c.upcoming, 'upcoming') : emptyHTML('🗓️', t('emptyUpcoming'));
  } else {
    renderCategoryChips();
    const q = search.trim().toLowerCase();
    const match = (x) => (!catFilter || x.category === catFilter)
      && (!q || [x.title, x.notes, x.category, ...x.checklist.map((c) => c.text)]
        .some((v) => (v || '').toLowerCase().includes(q)));
    const act = c.active.filter(match).sort(byPrioTitle);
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
    .concat(cats.map((c) => `<button class="chip-btn${c === catFilter ? ' active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`))
    .join('');
}

/* ================= list events ================= */

$('#list').addEventListener('click', (e) => {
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
  due: $('#fDue'), notes: $('#fNotes'),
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
  F.category.value = x ? x.category || '' : (catFilter || '');
  F.priority.value = String(x ? x.priority : 1);
  F.notes.value = x ? x.notes || '' : '';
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
  $('#fDueWrap').hidden = !(active && x.repeat);
  F.due.value = x && x.due ? x.due : '';
  $('#deleteBtn').hidden = !x;

  const hist = x ? x.history.slice(0, 15) : [];
  $('#historyBox').hidden = !hist.length;
  $('#historyList').innerHTML = hist
    .map((h) => `<li><span>${esc(fmt.dateWd(h.date))}</span><span>${esc(t(h.action === 'skip' ? 'hSkip' : 'hDone'))}</span></li>`)
    .join('');

  $('#catList').innerHTML = [...new Set(db.tasks.map((y) => y.category).filter(Boolean))]
    .map((c) => `<option value="${esc(c)}">`).join('');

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

  Object.assign(x, {
    title,
    category: F.category.value.trim(),
    priority: parseInt(F.priority.value, 10),
    notes: F.notes.value.trim(),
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
  save();
  dlg.close();
  render();
  if (isNew && x.due && x.due > today) toast(`${t('toastSaved')} · ${t('dueRel', { d: rel(x.due) })}`);
}

$('#taskForm').addEventListener('submit', (e) => { e.preventDefault(); saveEditor(); });
F.title.addEventListener('input', () => F.title.classList.remove('invalid'));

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
  sdlg.showModal();
});
$('#sLang').addEventListener('change', (e) => { db.settings.lang = e.target.value; save(); applyLanguage(); render(); });
$('#sTheme').addEventListener('change', (e) => { db.settings.theme = e.target.value; save(); applyTheme(); });
$('#sOverdueInToday').addEventListener('change', (e) => { db.settings.overdueInToday = e.target.checked; save(); render(); });
$('#sAutoComplete').addEventListener('change', (e) => { db.settings.autoComplete = e.target.checked; save(); });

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
    const data = normalize(JSON.parse(await file.text()));
    if (!confirm(t('importConfirm', { n: data.tasks.length }))) return;
    db.tasks = data.tasks;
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

/* ================= startup ================= */

$('#appVersion').textContent = VERSION;
applyTheme();
applyLanguage();
render();

// Re-render when the day changes (app left open overnight or resumed from background).
const checkDay = () => { if (S.todayKey() !== today) render(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
setInterval(checkDay, 60 * 1000);

// Keep data on the device even under storage pressure.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Expose for debugging in the console.
window.todo = { db: () => db, S };
