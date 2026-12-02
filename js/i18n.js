// English and German texts. {name} placeholders are filled in by t().

export const STR = {
  en: {
    appName: 'Todo',
    today: 'Today', overdue: 'Overdue', upcoming: 'Upcoming', all: 'All',
    anytime: 'Anytime', doneToday: 'Done today', finished: 'Finished',
    tasksActive: 'Active', clearFinished: 'Clear',
    emptyToday: 'Nothing left for today', emptyOverdue: 'Nothing overdue. Nice work!',
    emptyUpcoming: 'Nothing planned yet', emptyAll: 'No tasks yet. Tap + to add one.',
    emptySearch: 'No matching tasks',
    leftToday: '{n} open', overdueCount: '{n} overdue', allDone: 'All done 🎉',
    plannedCount: '{n} planned', taskCount: '{n} tasks',

    newTask: 'New task', editTask: 'Edit task',
    title: 'Title', titlePh: 'e.g. Water the plants',
    category: 'Category', categoryPh: 'e.g. Kitchen',
    priority: 'Priority', low: 'Low', normal: 'Normal', high: 'High',
    repeat: 'Repeat', date: 'Date', startsOn: 'Starts on', firstTime: 'First time on',
    dateHint: 'Leave empty if it has no specific date.',
    every: 'Every', nextDue: 'Next due', notes: 'Notes',
    unit_day: ['day', 'days'], unit_week: ['week', 'weeks'], unit_month: ['month', 'months'], unit_year: ['year', 'years'],
    mmDay: 'On the {n}', mmNth: 'On the {nth} {wd}', mmLastWd: 'On the last {wd}', mmLast: 'On the last day of the month',
    fromDone: 'Count from when I finish it',
    fromDoneHint: 'The next due date is counted from the day you complete it instead of a fixed calendar.',
    ends: 'Ends', never: 'Never', onDate: 'On date', afterCount: 'After X times',
    p_once: 'Once', p_daily: 'Daily', p_weekdays: 'Weekdays (Mon–Fri)', p_weekends: 'Weekends (Sat & Sun)',
    p_weekly: 'Weekly', p_biweekly: 'Every 2 weeks', p_monthly: 'Monthly', p_quarterly: 'Every 3 months',
    p_halfyearly: 'Every 6 months', p_yearly: 'Yearly', p_custom: 'Custom…',

    save: 'Save', cancel: 'Cancel', close: 'Close', delete: 'Delete', undo: 'Undo',
    markDone: 'Done', skip: 'Skip', postpone: 'Tomorrow', restore: 'Restore',
    confirmDelete: 'Delete “{t}”?', confirmClear: 'Remove all finished tasks?',
    needTitle: 'Please enter a title', needDate: 'Please pick a start date', needWeekday: 'Pick at least one weekday',
    toastDone: '“{t}” done', toastDoneNext: '“{t}” done · next {d}', toastSkipped: 'Skipped · next {d}',
    toastPostponed: 'Moved to tomorrow', toastDeleted: 'Task deleted', toastSaved: 'Saved', toastEnded: '“{t}” finished for good',

    daysOverdue: ['1 day overdue', '{n} days overdue'], missed: 'missed {n}×',
    dueRel: 'due {d}', lastDone: 'last done {d}', since: 'since {d}',
    rToday: 'today', rTomorrow: 'tomorrow', rYesterday: 'yesterday', rInDays: 'in {n} days', rDaysAgo: '{n} days ago',
    history: 'History', hDone: 'Done', hSkip: 'Skipped', noDate: 'no date', doneOn: 'done {d}',

    settings: 'Settings', language: 'Language', auto: 'Automatic', theme: 'Theme', light: 'Light', dark: 'Dark',
    overdueInToday: 'Also show overdue tasks in “Today”', install: 'Install as app',
    data: 'Data', export: 'Export backup', import: 'Import backup', wipe: 'Delete all data',
    storageNote: 'Your tasks are stored only on this device (nothing is uploaded). Export a backup from time to time.',
    importConfirm: 'Replace all current tasks with the {n} tasks from the backup?',
    importOk: 'Imported {n} tasks', importFail: 'That file could not be read',
    wipeConfirm: 'Really delete ALL tasks? This cannot be undone.',
    search: 'Search', allCats: 'All',
    checklist: 'Checklist', addItem: 'Add item', removeItem: 'Remove item', moveUp: 'Move up',
    clResetHint: 'Ticks are cleared each time the task repeats.',
    autoComplete: 'Complete a task automatically when all checklist items are ticked',
    modeList: 'List', modeWeek: 'Week', weekNo: 'Week {n}',
    prevWeek: 'Previous week', nextWeek: 'Next week', thisWeek: 'Go to this week', backToThisWeek: 'tap for this week',
    nothingPlanned: 'Nothing planned', planned: 'Planned', approx: 'approx. date',
    weekOpenThis: ['1 open task this week', '{n} open tasks this week'], weekOpen: ['1 task planned', '{n} tasks planned'],
    timeOfDay: 'Time of day', t_none: 'Any time', t_morning: 'Morning', t_midday: 'Midday', t_afternoon: 'Afternoon',
    t_evening: 'Evening', t_exact: 'Exact time…', t_clock: 'Time',
    plusOneDay: '+1 day', toastPostponedTo: 'Moved to {d}',
    swipeSetting: 'Swipe gestures (right = done, left = tomorrow)',
    swipeTip: 'Tip: swipe a task right to finish it, or left to move it to tomorrow.',
    rooms: 'Rooms & categories', manageRooms: 'Rooms & categories', addRoom: 'Add room', roomName: 'Name',
    icon: 'Icon', colour: 'Colour', noIcon: 'No icon', customIcon: 'Or type your own emoji', deleteRoom: 'Delete room',
    roomTasks: ['1 task', '{n} tasks'],
    noRooms: 'No rooms yet. Add one here, or type a category when editing a task.',
    confirmDeleteRoom: 'Delete “{r}”? It will be removed from {n} task(s) — the tasks themselves stay.',
    confirmMergeRoom: '“{r}” already exists. Move all tasks into it?',
    reorder: 'Drag to reorder (or use the arrow keys)',
  },

  de: {
    appName: 'Todo',
    today: 'Heute', overdue: 'Überfällig', upcoming: 'Demnächst', all: 'Alle',
    anytime: 'Jederzeit', doneToday: 'Heute erledigt', finished: 'Abgeschlossen',
    tasksActive: 'Aktiv', clearFinished: 'Leeren',
    emptyToday: 'Für heute ist nichts mehr offen', emptyOverdue: 'Nichts überfällig. Super!',
    emptyUpcoming: 'Noch nichts geplant', emptyAll: 'Noch keine Aufgaben. Tippe auf +, um eine anzulegen.',
    emptySearch: 'Keine passenden Aufgaben',
    leftToday: '{n} offen', overdueCount: '{n} überfällig', allDone: 'Alles erledigt 🎉',
    plannedCount: '{n} geplant', taskCount: '{n} Aufgaben',

    newTask: 'Neue Aufgabe', editTask: 'Aufgabe bearbeiten',
    title: 'Titel', titlePh: 'z. B. Blumen gießen',
    category: 'Kategorie', categoryPh: 'z. B. Küche',
    priority: 'Priorität', low: 'Niedrig', normal: 'Normal', high: 'Hoch',
    repeat: 'Wiederholung', date: 'Datum', startsOn: 'Beginnt am', firstTime: 'Erstes Mal am',
    dateHint: 'Leer lassen, wenn es kein bestimmtes Datum gibt.',
    every: 'Alle', nextDue: 'Nächste Fälligkeit', notes: 'Notizen',
    unit_day: ['Tag', 'Tage'], unit_week: ['Woche', 'Wochen'], unit_month: ['Monat', 'Monate'], unit_year: ['Jahr', 'Jahre'],
    mmDay: 'Am {n}. des Monats', mmNth: 'Am {nth} {wd}', mmLastWd: 'Am letzten {wd}', mmLast: 'Am letzten Tag des Monats',
    fromDone: 'Ab Erledigung zählen',
    fromDoneHint: 'Die nächste Fälligkeit wird ab dem Tag berechnet, an dem du die Aufgabe erledigst – nicht nach festem Kalender.',
    ends: 'Endet', never: 'Nie', onDate: 'Am Datum', afterCount: 'Nach X Mal',
    p_once: 'Einmalig', p_daily: 'Täglich', p_weekdays: 'Werktags (Mo–Fr)', p_weekends: 'Wochenende (Sa & So)',
    p_weekly: 'Wöchentlich', p_biweekly: 'Alle 2 Wochen', p_monthly: 'Monatlich', p_quarterly: 'Alle 3 Monate',
    p_halfyearly: 'Alle 6 Monate', p_yearly: 'Jährlich', p_custom: 'Benutzerdefiniert…',

    save: 'Speichern', cancel: 'Abbrechen', close: 'Schließen', delete: 'Löschen', undo: 'Rückgängig',
    markDone: 'Erledigt', skip: 'Überspringen', postpone: 'Auf morgen', restore: 'Wiederherstellen',
    confirmDelete: '„{t}“ löschen?', confirmClear: 'Alle abgeschlossenen Aufgaben entfernen?',
    needTitle: 'Bitte einen Titel eingeben', needDate: 'Bitte ein Startdatum wählen', needWeekday: 'Mindestens einen Wochentag wählen',
    toastDone: '„{t}“ erledigt', toastDoneNext: '„{t}“ erledigt · nächstes Mal {d}', toastSkipped: 'Übersprungen · nächstes Mal {d}',
    toastPostponed: 'Auf morgen verschoben', toastDeleted: 'Aufgabe gelöscht', toastSaved: 'Gespeichert', toastEnded: '„{t}“ ist endgültig abgeschlossen',

    daysOverdue: ['1 Tag überfällig', '{n} Tage überfällig'], missed: '{n}× verpasst',
    dueRel: 'fällig {d}', lastDone: 'zuletzt {d}', since: 'seit {d}',
    rToday: 'heute', rTomorrow: 'morgen', rYesterday: 'gestern', rInDays: 'in {n} Tagen', rDaysAgo: 'vor {n} Tagen',
    history: 'Verlauf', hDone: 'Erledigt', hSkip: 'Übersprungen', noDate: 'ohne Datum', doneOn: 'erledigt {d}',

    settings: 'Einstellungen', language: 'Sprache', auto: 'Automatisch', theme: 'Design', light: 'Hell', dark: 'Dunkel',
    overdueInToday: 'Überfällige Aufgaben auch unter „Heute“ zeigen', install: 'Als App installieren',
    data: 'Daten', export: 'Backup exportieren', import: 'Backup importieren', wipe: 'Alle Daten löschen',
    storageNote: 'Deine Aufgaben werden nur auf diesem Gerät gespeichert (nichts wird hochgeladen). Exportiere ab und zu ein Backup.',
    importConfirm: 'Alle aktuellen Aufgaben durch die {n} Aufgaben aus dem Backup ersetzen?',
    importOk: '{n} Aufgaben importiert', importFail: 'Die Datei konnte nicht gelesen werden',
    wipeConfirm: 'Wirklich ALLE Aufgaben löschen? Das kann nicht rückgängig gemacht werden.',
    search: 'Suchen', allCats: 'Alle',
    checklist: 'Checkliste', addItem: 'Punkt hinzufügen', removeItem: 'Punkt entfernen', moveUp: 'Nach oben',
    clResetHint: 'Die Häkchen werden bei jeder Wiederholung zurückgesetzt.',
    autoComplete: 'Aufgabe automatisch abhaken, wenn alle Punkte der Checkliste erledigt sind',
    modeList: 'Liste', modeWeek: 'Woche', weekNo: 'KW {n}',
    prevWeek: 'Vorherige Woche', nextWeek: 'Nächste Woche', thisWeek: 'Zur aktuellen Woche', backToThisWeek: 'tippen für diese Woche',
    nothingPlanned: 'Nichts geplant', planned: 'Geplant', approx: 'ungefähres Datum',
    weekOpenThis: ['1 offene Aufgabe diese Woche', '{n} offene Aufgaben diese Woche'], weekOpen: ['1 Aufgabe geplant', '{n} Aufgaben geplant'],
    timeOfDay: 'Tageszeit', t_none: 'Egal wann', t_morning: 'Morgens', t_midday: 'Mittags', t_afternoon: 'Nachmittags',
    t_evening: 'Abends', t_exact: 'Genaue Uhrzeit…', t_clock: 'Uhrzeit',
    plusOneDay: '+1 Tag', toastPostponedTo: 'Verschoben auf {d}',
    swipeSetting: 'Wischgesten (rechts = erledigt, links = auf morgen)',
    swipeTip: 'Tipp: Wische eine Aufgabe nach rechts, um sie abzuhaken, oder nach links, um sie auf morgen zu verschieben.',
    rooms: 'Räume & Kategorien', manageRooms: 'Räume & Kategorien', addRoom: 'Raum hinzufügen', roomName: 'Name',
    icon: 'Symbol', colour: 'Farbe', noIcon: 'Kein Symbol', customIcon: 'Oder eigenes Emoji eingeben', deleteRoom: 'Raum löschen',
    roomTasks: ['1 Aufgabe', '{n} Aufgaben'],
    noRooms: 'Noch keine Räume. Lege hier einen an oder gib beim Bearbeiten einer Aufgabe eine Kategorie ein.',
    confirmDeleteRoom: '„{r}“ löschen? Die Kategorie wird von {n} Aufgabe(n) entfernt – die Aufgaben selbst bleiben.',
    confirmMergeRoom: '„{r}“ gibt es schon. Alle Aufgaben dorthin verschieben?',
    reorder: 'Ziehen zum Sortieren (oder Pfeiltasten)',
  },
};

export function detectLang() {
  const langs = navigator.languages || [navigator.language || 'en'];
  for (const l of langs) {
    const c = String(l).slice(0, 2).toLowerCase();
    if (c === 'de') return 'de';
    if (c === 'en') return 'en';
  }
  return 'en';
}

/** Ordinal for "the 2nd Tuesday" / "am 2. Dienstag". */
export function ordinal(lang, n) {
  if (lang === 'de') return `${n}.`;
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/**
 * Human readable schedule, e.g. "Every 2 weeks on Mon, Thu" / "Alle 2 Wochen am Mo, Do".
 * fmt provides locale helpers: wdShort(isoDay), wdLong(isoDay), monthDay(dateKey), date(dateKey).
 */
export function describeRepeat(lang, task, fmt, helpers) {
  const r = task.repeat;
  if (!r) return '';
  const n = Math.max(1, r.every | 0);
  const de = lang === 'de';
  const unitWord = (u, count) => STR[lang]['unit_' + u][count === 1 ? 0 : 1];

  let base;
  if (n === 1) {
    base = de
      ? { day: 'Jeden Tag', week: 'Jede Woche', month: 'Jeden Monat', year: 'Jedes Jahr' }[r.unit]
      : { day: 'Every day', week: 'Every week', month: 'Every month', year: 'Every year' }[r.unit];
  } else {
    base = de ? `Alle ${n} ${unitWord(r.unit, n)}` : `Every ${n} ${unitWord(r.unit, n)}`;
  }

  let out;
  if (r.fromDone) {
    out = de ? `${n} ${unitWord(r.unit, n)} nach Erledigung` : `${n} ${unitWord(r.unit, n)} after completion`;
  } else if (r.unit === 'week') {
    const wds = (r.weekdays && r.weekdays.length ? r.weekdays : [helpers.isoWeekday(task.start)]).slice().sort();
    let list;
    if (wds.length === 7) list = null;
    else if (wds.join() === '1,2,3,4,5') list = de ? 'Mo–Fr' : 'Mon–Fri';
    else list = wds.map(fmt.wdShort).join(', ');
    out = list ? `${base} ${de ? 'am' : 'on'} ${list}` : base;
    if (wds.length === 7 && n === 1) out = de ? 'Jeden Tag' : 'Every day';
  } else if (r.unit === 'month') {
    const wd = fmt.wdShort(helpers.isoWeekday(task.start));
    let what;
    switch (r.monthMode) {
      case 'last': what = de ? 'am letzten Tag' : 'on the last day'; break;
      case 'lastwd': what = de ? `am letzten ${wd}` : `on the last ${wd}`; break;
      case 'nth': what = de ? `am ${ordinal(lang, helpers.nthOfMonth(task.start))} ${wd}` : `on the ${ordinal(lang, helpers.nthOfMonth(task.start))} ${wd}`; break;
      default: {
        const d = helpers.parse(task.start).getDate();
        what = de ? `am ${d}.` : `on the ${ordinal(lang, d)}`;
      }
    }
    out = `${base} ${what}`;
  } else if (r.unit === 'year') {
    out = `${base} ${de ? 'am' : 'on'} ${fmt.monthDay(task.start)}`;
  } else {
    out = base;
  }

  if (r.endType === 'date' && r.endDate) out += de ? ` · bis ${fmt.date(r.endDate)}` : ` · until ${fmt.date(r.endDate)}`;
  if (r.endType === 'count' && r.endCount) out += de ? ` · ${task.count || 0}/${r.endCount}×` : ` · ${task.count || 0}/${r.endCount}×`;
  return out;
}
