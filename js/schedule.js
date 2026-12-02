// Date helpers and recurrence logic.
// All dates are local calendar days stored as 'YYYY-MM-DD' strings,
// which compare correctly as plain strings.

const pad = (n) => String(n).padStart(2, '0');

export const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Noon avoids daylight-saving edge cases when adding days.
export const parse = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const todayKey = () => toKey(new Date());
export const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
export const isoWeekday = (k) => { const w = parse(k).getDay(); return w === 0 ? 7 : w; }; // Mon=1 … Sun=7
export const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
export const maxKey = (a, b) => (a > b ? a : b);

export function addDays(k, n) {
  const d = parse(k);
  d.setDate(d.getDate() + n);
  return toKey(d);
}

export function addMonths(k, n) {
  const d = parse(k);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, daysInMonth(d.getFullYear(), d.getMonth())));
  return toKey(d);
}

export function addUnit(k, unit, n) {
  switch (unit) {
    case 'day': return addDays(k, n);
    case 'week': return addDays(k, 7 * n);
    case 'month': return addMonths(k, n);
    case 'year': return addMonths(k, 12 * n);
  }
  return addDays(k, n);
}

const mondayOf = (k) => addDays(k, 1 - isoWeekday(k));

/** Which week of the month a date falls in: 1–5. */
export const nthOfMonth = (k) => Math.ceil(parse(k).getDate() / 7);
/** True if the date is the last occurrence of its weekday in its month. */
export const isLastWeekdayOfMonth = (k) => {
  const d = parse(k);
  return d.getDate() + 7 > daysInMonth(d.getFullYear(), d.getMonth());
};

/**
 * Does a fixed-schedule repeating task occur on date k?
 * task.start is the anchor date; task.repeat holds the rule:
 *   unit: 'day' | 'week' | 'month' | 'year'
 *   every: interval (1 = every unit, 2 = every other …)
 *   weekdays: [1..7] for weekly rules
 *   monthMode: 'day' (same day number) | 'nth' (e.g. 2nd Tuesday)
 *              | 'lastwd' (last Tuesday) | 'last' (last day of month)
 *   endType: 'never' | 'date' | 'count', endDate, endCount
 */
export function occurs(task, k) {
  const r = task.repeat;
  const s = task.start;
  if (!r || !s || k < s) return false;
  if (r.endType === 'date' && r.endDate && k > r.endDate) return false;
  const every = Math.max(1, r.every | 0);

  switch (r.unit) {
    case 'day':
      return diffDays(s, k) % every === 0;

    case 'week': {
      const wds = r.weekdays && r.weekdays.length ? r.weekdays : [isoWeekday(s)];
      if (!wds.includes(isoWeekday(k))) return false;
      const weeks = Math.round(diffDays(mondayOf(s), mondayOf(k)) / 7);
      return weeks % every === 0;
    }

    case 'month': {
      const a = parse(s), b = parse(k);
      const months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
      if (months % every !== 0) return false;
      const day = b.getDate();
      const last = daysInMonth(b.getFullYear(), b.getMonth());
      switch (r.monthMode) {
        case 'last': return day === last;
        case 'nth': return isoWeekday(k) === isoWeekday(s) && nthOfMonth(k) === Math.min(nthOfMonth(s), 4);
        case 'lastwd': return isoWeekday(k) === isoWeekday(s) && day + 7 > last;
        default: return day === Math.min(a.getDate(), last); // 31st → last day in short months
      }
    }

    case 'year': {
      const a = parse(s), b = parse(k);
      if ((b.getFullYear() - a.getFullYear()) % every !== 0) return false;
      if (b.getMonth() !== a.getMonth()) return false;
      return b.getDate() === Math.min(a.getDate(), daysInMonth(b.getFullYear(), b.getMonth()));
    }
  }
  return false;
}

/** First occurrence strictly after date k (or null if the rule has ended). */
export function nextOccurrence(task, k) {
  const r = task.repeat;
  let d = maxKey(addDays(k, 1), task.start);
  // Worst case: yearly rules (e.g. Feb 29 → Feb 28) need ~366 × interval days.
  const limit = 370 * Math.max(1, r.every | 0) + 400;
  for (let i = 0; i < limit; i++) {
    if (r.endType === 'date' && r.endDate && d > r.endDate) return null;
    if (occurs(task, d)) return d;
    d = addDays(d, 1);
  }
  return null;
}

/** First occurrence on or after date k. */
export const occurrenceFrom = (task, k) => nextOccurrence(task, addDays(k, -1));

/** Due date for a brand-new task. */
export function initialDue(task) {
  if (!task.repeat) return task.start || null;
  if (task.repeat.fromDone) return task.start;
  return occurrenceFrom(task, task.start);
}

/**
 * Due date after the task is completed (or skipped) on `today`.
 * Missed occurrences collapse into one: the next due date is always in
 * the future, so a task never shows up twice.
 */
export function dueAfter(task, today, action) {
  const r = task.repeat;
  const from = maxKey(task.due || today, today);
  if (r.fromDone) {
    const next = addUnit(action === 'skip' ? from : today, r.unit, Math.max(1, r.every | 0));
    return r.endType === 'date' && r.endDate && next > r.endDate ? null : next; // null = the task has ended
  }
  return nextOccurrence(task, from);
}

/** How many scheduled occurrences were missed between the due date and today. */
export function missedCount(task, today) {
  if (!task.repeat || task.repeat.fromDone || !task.due || task.due >= today) return 0;
  let n = 0;
  let d = task.due;
  while (d && d < today && n < 999) {
    n++;
    d = nextOccurrence(task, d);
  }
  return n;
}
