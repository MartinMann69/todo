# Todo – Chores & Tasks

A small to-do app for chores and one-off tasks, in English and German.
It is an installable web app (PWA): open it in Chrome on your phone and choose **Install app** / **Add to Home screen**.

## Features

- **Repeat options**: once (with or without a date), daily, weekdays, weekends, weekly, every 2 weeks,
  monthly, every 3 / 6 months, yearly, or custom:
  - every *N* days / weeks / months / years
  - weekly on any set of weekdays (e.g. Mon + Thu every 2 weeks)
  - monthly on a day number, on the *n*th weekday (2nd Tuesday), on the last weekday (last Friday) or on the last day of the month
  - **count from completion** (e.g. "change bedsheets 14 days after I last did it")
  - ends never, on a date, or after *N* times
- **Unfinished tasks carry over**: anything not done stays in **Overdue** (red, at the top of *Today*, plus its own tab)
  until you do it. A repeating task only ever appears **once** — missed occurrences are collapsed and shown as "missed 3×".
  When you finally complete it, the next due date jumps to the next future occurrence.
- **Skip** an occurrence, **move to tomorrow**, or change the next due date by hand.
- **Swipe** a task right to finish it, left to move it to tomorrow (can be turned off in Settings).
- **Time of day**: morning, midday, afternoon, evening or an exact time — tasks are sorted by it within each day.
- Tabs: Today · Overdue · Upcoming · All (with search and category filter).
- **Week view** (in *Upcoming*, switchable to a plain list): Monday–Sunday with every day a repeating task is planned on
  (future dates shown faded), overdue tasks on today, and what you finished on past days. Browse weeks with ‹ ›.
- **Checklists** inside tasks (e.g. "Clean bathroom": sink, toilet, mirror) — tick items right in the list; the task completes itself when everything is ticked (can be turned off), and repeating tasks start with a fresh checklist each time.
- **Rooms** (categories) with a colour and an icon — guessed from the name (Kitchen/Küche 🍳, Bathroom/Bad 🛁 …) or
  picked in *Settings → Rooms & categories*, where rooms can also be renamed, merged and deleted.
- **Home tab**: a rough 3D model of your home — floors stacked with stairs, rooms coloured by status (overdue / due
  today / on track) or by how long ago they were last done. Tap a room to see and tick its tasks. Setup takes a few
  taps (pick the number of floors; your rooms are placed automatically), then adjust it on a simple grid per floor.
  Each staircase is its own room with tasks; turn it with ⟳ and set ▲ up or ▼ down.
- **Your own order**: drag the ⠿ handle (or use the arrow keys on it) in Today and All; time of day still comes first.
- Priorities, notes, history per task, undo for every action.
- Light / dark mode, works offline, data stays on your device (export / import a backup in Settings).

## Publish with GitHub Pages

1. Merge this into `main` and push.
2. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder `/ (root)`.
3. After a minute the app is live at `https://<your-user>.github.io/todo/`.
4. Open that URL in Chrome on your phone → menu **⋮ → Install app**.

## Run locally

Any static file server works, for example:

```sh
python -m http.server 8765
```

Then open http://localhost:8765.

## Files

- `index.html`, `styles.css` – UI
- `js/app.js` – app logic and rendering
- `js/schedule.js` – date and repeat calculations
- `js/i18n.js` – English and German texts
- `sw.js`, `manifest.webmanifest`, `icons/` – installable / offline support
