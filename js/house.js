// The "Home" tab: a rough 3D model of the home (floors, rooms, stairs) that shows which
// rooms need attention. Rooms are the app's categories, so tasks map to them by name.
//
// Data (db.house):
//   { w, h,                         grid size of every floor, in cells
//     floors: [{ id, name }],       index 0 = lowest floor
//     items:  [{ id, floor, kind: 'room' | 'stairs', cat, x, y, w, h, dir?, vert? }] }   cat = room name
//   stairs: dir = which way you walk on the plan (S/W/N/E), vert = 'up' (to the floor above, default)
//   or 'down' (to the floor below)

import * as S from './schedule.js';

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

const WALL = 26;   // maximum wall height in px (walls scale down with small tiles)
const GAP = 165;   // vertical distance between floors in px
const MIN_SIZE = 4;
const MAX_W = 30;  // grid size limits (more tiles = finer room shapes)
const MAX_H = 24;
// Staircases run "up" towards one side: S = down on the plan, N = up, E = right, W = left.
const DIRS = ['S', 'W', 'N', 'E'];                 // clockwise order on the plan
const DIR_ARROW = { S: '↓', W: '←', N: '↑', E: '→' };
const DIR_TURN = { S: 0, N: 180, E: -90, W: 90 }; // rotation of the step run (drawn rising towards +y)
const STEPS = 7;   // steps drawn per staircase

// Glow colours on the dark 3D screen: cyan = all good (the hologram colour), then warmer = more urgent.
const COL = { red: '#ff4d5e', amber: '#ffb020', green: '#22d3ee', lime: '#a3e635', grey: '#5f7f8f' };
const DEFAULT_ROT = -8;
const DEFAULT_TILT = 60;

// scale: how often "Finer grid ×2" was applied (1, 2, 4 …) — new items are sized to match.
export const emptyHouse = () => ({ w: 10, h: 8, scale: 1, floors: [], items: [] });

function clampInt(v, lo, hi, dflt) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
}

/** Sanitize stored/imported house data. */
export function normalizeHouse(h) {
  const out = emptyHouse();
  if (!h || typeof h !== 'object') return out;
  out.w = clampInt(h.w, MIN_SIZE, MAX_W, 10);
  out.h = clampInt(h.h, MIN_SIZE, MAX_H, 8);
  out.scale = [1, 2, 4, 8].includes(h.scale) ? h.scale : 1;
  out.floors = (Array.isArray(h.floors) ? h.floors : [])
    .filter((f) => f && f.id)
    .map((f) => ({ id: String(f.id), name: String(f.name || '').slice(0, 30) }));
  const ids = new Set(out.floors.map((f) => f.id));
  out.items = (Array.isArray(h.items) ? h.items : [])
    .filter((i) => i && i.id && ids.has(String(i.floor)))
    .map((i) => {
      const kind = i.kind === 'stairs' ? 'stairs' : 'room';
      const w = clampInt(i.w, 1, out.w, 2);
      const hh = clampInt(i.h, 1, out.h, 2);
      return {
        id: String(i.id), floor: String(i.floor), kind,
        cat: String(i.cat || '').trim().slice(0, 40), // stairs have a name too (each staircase is its own "room")
        x: clampInt(i.x, 0, out.w - w, 0), y: clampInt(i.y, 0, out.h - hh, 0), w, h: hh,
        ...(kind === 'stairs' ? { dir: DIRS.includes(i.dir) ? i.dir : 'S', vert: i.vert === 'down' ? 'down' : 'up' } : {}),
      };
    })
    .filter((i) => i.kind === 'stairs' || i.cat);
  return out;
}

/* ---------- automatic setup ---------- */

// Which kind of room a name describes (English and German); null = not a physical room.
const KIND_RULES = [
  ['attic', /attic|dachboden|dachgeschoss|speicher/i],
  ['basement', /keller|basement|cellar|heizung|heizraum|boiler|utility ?room|hauswirtschaft|\bhwr\b/i],
  ['pantry', /pantry|vorrat|speisekammer/i],
  ['laundry', /laundry|wäsche|waesche|waschk/i],
  ['storage', /storage|abstell|lager/i],
  ['wc', /\bwc\b|toilet/i],
  ['bath', /bath|\bbad\b|badezimmer|dusch|shower/i],
  ['kids', /\bkids?\b|kinder|child|baby|nursery/i],
  // only clearly room-like names, so categories like "Fitness" or "Party" stay off the plan
  ['hobby', /rec ?room|recreation room|hobby ?(room|raum|keller)|game ?room|games ?room|spielkeller|party ?(room|raum|keller)|fitness ?(room|raum)|home gym/i],
  ['bed', /bed|schlaf|guest|gäste|gaeste/i],
  ['kitchen', /kitchen|küche|kueche/i],
  ['living', /living|wohn|lounge|dining|esszimmer/i],
  ['office', /office|büro|buero|arbeitszimmer|study/i],
  ['hall', /hall|flur|diele|entrance|eingang|corridor|foyer/i],
  ['garage', /garage/i],
];
const SIZES = {
  living: [4, 3], kitchen: [3, 3], bed: [3, 3], kids: [3, 3], bath: [3, 2], wc: [2, 2], hall: [2, 3],
  office: [3, 3], laundry: [3, 2], storage: [2, 2], garage: [3, 4], basement: [3, 3], attic: [4, 3],
  pantry: [2, 2], hobby: [4, 3],
};
// Floors a kind of room prefers, best first.
const PREFERRED = {
  basement: ['basement'], laundry: ['basement', 'ground'], storage: ['basement', 'attic', 'ground'],
  attic: ['attic', 'upper', 'ground'], bed: ['upper', 'ground'], kids: ['upper', 'ground'], bath: ['upper', 'ground'],
  wc: ['ground', 'upper'], kitchen: ['ground'], living: ['ground'], office: ['ground', 'upper'],
  hall: ['ground'], garage: ['ground', 'basement'], pantry: ['ground'], hobby: ['basement', 'ground', 'attic'],
};
// Typical rooms for floors that would otherwise stay empty.
const DEFAULTS = { basement: ['laundry', 'storage'], ground: ['kitchen', 'living', 'hall', 'wc'], upper: ['bed', 'bath', 'kids'], attic: ['attic'] };
const LAYOUTS = {
  one: ['ground'], two: ['ground', 'upper'], twoB: ['basement', 'ground', 'upper'], threeB: ['basement', 'ground', 'upper', 'attic'],
};

// Names of staircases ("Stairs Basement", "Treppe Keller" …) — never auto-placed as rooms.
const STAIR_NAME = /\bstairs?\b|\bstaircase\b|treppe/i;
const kindOf = (name) => (KIND_RULES.find(([, re]) => re.test(name)) || [])[0] || null;

/** First free spot for a w×h block on a floor, or null. */
function findSpot(house, floorId, w, h, ignoreId) {
  const busy = house.items.filter((i) => i.floor === floorId && i.id !== ignoreId);
  for (let y = 0; y + h <= house.h; y++) {
    for (let x = 0; x + w <= house.w; x++) {
      if (!busy.some((b) => x < b.x + b.w && b.x < x + w && y < b.y + b.h && b.y < y + h)) return { x, y };
    }
  }
  return null;
}

export function createHouse(app) {
  // app: { db, save, render, t, esc, roomMeta, allRooms, rel, today, itemHTML, byDue, toast, openEditor }
  const t = app.t;
  const esc = app.esc;
  const H = () => app.db().house;
  const mode = () => app.db().settings.houseMode || 'status';

  let floorSel = 'all'; // 'all' or a floor id
  let rot = DEFAULT_ROT;   // view rotation (deg) — nearly front-on
  let tilt = DEFAULT_TILT; // view tilt (deg)
  let zoom = 1;
  let selected = null;  // selected house item id
  let cell = 26;        // px per grid cell in the 3D view (before zoom); adapts to the house size
  let fit = 1;          // automatic scale so the whole house fits the stage; the user's zoom multiplies it
  let wall = WALL;      // wall height for the current tile size

  /* ---------- room status ---------- */

  function roomStatus(cat) {
    const today = app.today();
    let overdue = 0;
    let dueToday = 0;
    let open = 0;
    let last = null;
    for (const x of app.db().tasks) {
      if (x.category !== cat) continue;
      for (const h of x.history) if (h.action === 'done' && (!last || h.date > last)) last = h.date;
      if (x.done) continue;
      open++;
      if (x.due && x.due < today) overdue++;
      else if (x.due === today) dueToday++;
    }
    return { overdue, dueToday, open, last, days: last ? S.diffDays(last, today) : null };
  }

  function statusColor(st) {
    if (mode() === 'last') {
      if (st.days === null) return COL.grey;
      return st.days <= 2 ? COL.green : st.days <= 7 ? COL.lime : st.days <= 14 ? COL.amber : COL.red;
    }
    if (!st.open) return COL.grey;
    return st.overdue ? COL.red : st.dueToday ? COL.amber : COL.green;
  }

  const floorColor = (it, st) => (mode() === 'colour' ? app.roomMeta(it.cat).color : statusColor(st));

  /** "2 overdue · 1 today · last done 3 days ago" */
  function statsText(st) {
    const parts = [];
    if (st.overdue) parts.push(t('overdueN', { n: st.overdue }));
    if (st.dueToday) parts.push(t('todayN', { n: st.dueToday }));
    if (!st.overdue && !st.dueToday && st.open) parts.push(t('openN', { n: st.open }));
    parts.push(st.last ? t('lastDoneAgo', { d: app.rel(st.last) }) : t('neverDone'));
    return parts.join(' · ');
  }

  const floorName = (id) => (H().floors.find((f) => f.id === id) || {}).name || '';
  const placedCats = () => new Set(H().items.filter((i) => i.cat).map((i) => i.cat));

  /* ---------- view ---------- */

  function subtitle() {
    if (!H().floors.length) return '';
    const n = [...placedCats()].filter((c) => { const s = roomStatus(c); return s.overdue || s.dueToday; }).length;
    return n ? t('roomsNeedAttention', { n }) : t('allRoomsOk');
  }

  function viewHTML() {
    nameStairs();
    const h = H();
    if (!h.floors.length) return setupHTML();
    if (floorSel !== 'all' && !h.floors.some((f) => f.id === floorSel)) floorSel = 'all';
    if (selected && !h.items.some((i) => i.id === selected)) selected = null;
    return controlsHTML() + stageHTML() + legendHTML() + panelHTML();
  }

  function setupHTML() {
    const b = (key) => `<button type="button" class="btn h-layout" data-hlayout="${key}">${esc(t('lay_' + key))}</button>`;
    return `<div class="h-setup">
      <div class="big">🏠</div>
      <h2>${esc(t('houseSetupTitle'))}</h2>
      <p>${esc(t('houseSetupText'))}</p>
      <div class="h-layouts">${b('one')}${b('two')}${b('twoB')}${b('threeB')}</div>
      <button type="button" class="text-btn" data-hlayout="empty">${esc(t('lay_empty'))}</button>
    </div>`;
  }

  function controlsHTML() {
    const floors = H().floors;
    const chip = (id, label) => `<button type="button" class="chip-btn${floorSel === id ? ' active' : ''}" data-hfloor="${esc(id)}">${esc(label)}</button>`;
    const m = mode();
    const seg = (k) => `<button type="button" data-hmode="${k}" aria-pressed="${m === k}" class="${m === k ? 'on' : ''}">${esc(t('m_' + k))}</button>`;
    return `<div class="chips h-floors">${floors.length > 1 ? chip('all', t('allFloors')) : ''}${floors.map((f) => chip(f.id, f.name)).join('')}</div>
      <div class="h-bar">
        <div class="seg h-mode" role="group">${seg('status')}${seg('last')}${seg('colour')}</div>
        <button type="button" class="btn h-edit" data-hedit aria-label="${esc(t('editHome'))}" title="${esc(t('editHome'))}">✏️</button>
      </div>`;
  }

  function stageHTML() {
    const h = H();
    const floors = floorSel === 'all' ? h.floors : h.floors.filter((f) => f.id === floorSel);
    cell = Math.max(10, Math.min(34, Math.floor(210 / Math.max(h.w, h.h))));
    wall = Math.round(Math.max(12, Math.min(WALL, cell * 1.1))); // finer grids get lower walls
    const W = h.w * cell;
    const D = h.h * cell;
    // Stairs leading below the lowest shown floor (or above the highest) reach one floor further:
    // count that reach, so the whole flight fits in the view.
    const hasStairs = (f, vert) => !!f && h.items.some((i) => i.floor === f.id && i.kind === 'stairs' && (i.vert === 'down' ? 'down' : 'up') === vert);
    const reachDown = hasStairs(floors[0], 'down') ? GAP : 0;
    const reachUp = hasStairs(floors[floors.length - 1], 'up') ? GAP : 0;
    const spanZ = (floors.length - 1) * GAP + reachDown + reachUp;
    const zc = (floors.length - 1) * GAP / 2 + (reachUp - reachDown) / 2;
    // Never taller than ~55% of the screen: the stage captures touches, so the page must stay scrollable.
    const height = Math.max(240, Math.min(560, 300 + Math.round((spanZ / GAP) * 95), Math.round(window.innerHeight * 0.55)));
    // Fit the default (front-on) view into the stage: projected height of the stacked floors, and the
    // width including the floor tags on the left.
    const rad = (DEFAULT_TILT * Math.PI) / 180;
    const projH = spanZ * Math.sin(rad) + D * Math.cos(rad) + wall + 40;
    const listEl = document.getElementById('list');
    const cs = getComputedStyle(listEl);
    const stageW = (listEl.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) || 350;
    const r0 = (Math.abs(DEFAULT_ROT) * Math.PI) / 180;
    const projW = W * Math.cos(r0) + D * Math.sin(r0);
    // 0.85: margin for perspective, which draws the nearest rows a bit larger
    fit = Math.max(0.35, Math.min(1.3, (height * 0.9) / projH, (stageW * 0.85) / (projW + 170)));
    const html = floors.map((f, level) => {
      const items = h.items.filter((i) => i.floor === f.id)
        // far rooms first, so nearer ones are painted on top where depth sorting is ambiguous
        .sort((a, b) => (a.x + a.w / 2 + a.y + a.h / 2) - (b.x + b.w / 2 + b.y + b.h / 2));
      return `<div class="hfloor" style="transform: translateZ(${level * GAP}px)">
        <div class="slab"></div>
        <span class="flabel">${esc(f.name)}</span>
        ${items.map(item3dHTML).join('')}
      </div>`;
    }).join('');
    return `<div class="stage" data-hstage style="height:${height}px">
      <div class="scene" style="width:${W}px;height:${D}px;--rot:${rot}deg;--tilt:${tilt}deg;--zoom:${fit * zoom};--zc:${zc}px;--wh:${wall}px;--shift:${Math.round(62 * fit)}px">${html}</div>
      <div class="stage-btns">
        <button type="button" data-hview="left" aria-label="${esc(t('rotateLeft'))}">⟲</button>
        <button type="button" data-hview="right" aria-label="${esc(t('rotateRight'))}">⟳</button>
        <button type="button" data-hview="out" aria-label="${esc(t('zoomOut'))}">−</button>
        <button type="button" data-hview="in" aria-label="${esc(t('zoomIn'))}">+</button>
        <button type="button" data-hview="reset" aria-label="${esc(t('resetView'))}">⌂</button>
      </div>
    </div>`;
  }

  function item3dHTML(it) {
    // Rooms are drawn a little smaller than their cells so each reads as its own glass box.
    const g = it.kind === 'stairs' ? 0 : Math.max(2, Math.round(cell * 0.12));
    const box = `left:${it.x * cell + g}px;top:${it.y * cell + g}px;width:${it.w * cell - 2 * g}px;height:${it.h * cell - 2 * g}px`;
    const st = roomStatus(it.cat);
    const due = st.overdue + st.dueToday;
    if (it.kind === 'stairs') {
      // A staircase is its own "room" with tasks: steps glow in its status colour, with name and badge.
      // Drawn as a diagonal run of floating glass blocks (each step a small box), rising towards +y,
      // then turned to its direction.
      const dir = it.dir || 'S';
      const sideways = dir === 'E' || dir === 'W';
      const run = (sideways ? it.w : it.h) * cell;    // length of the run
      const across = (sideways ? it.h : it.w) * cell; // width of the steps
      const depth = run / STEPS;
      const thick = Math.round(GAP / STEPS * 0.55);  // block height: leaves a gap to the next block
      const down = it.vert === 'down';         // down: from this floor to the one below
      const faces = '<i class="sf st"></i><i class="sf sb"></i><i class="sf sn"></i><i class="sf ss"></i><i class="sf sw"></i><i class="sf se"></i>';
      const steps = Array.from({ length: STEPS }, (_, i) => {
        // Up: step i is (i+1)/STEPS of the way to the floor above. Down: the same flight seen from
        // the top, so the first step is level with this floor and the last is one step above the floor below.
        const z = down ? -Math.round((i * GAP) / STEPS) : Math.round(((i + 1) * GAP) / STEPS);
        return `<i class="sbox" style="top:${(i * depth).toFixed(1)}px;height:${(depth * 1.15).toFixed(1)}px;transform:translateZ(${z}px)">${faces}</i>`;
      }).join('')
        // Two slanted side rails (thin boxes) carry the blocks, so the climb reads as one angled flight.
        + ['calc(12% - 5px)', 'calc(88% + 1px)'].map((left) => `<i class="sbox rail" style="left:${left};height:${Math.hypot(run, GAP).toFixed(1)}px;transform:rotateX(${((down ? -1 : 1) * Math.atan2(GAP, run) * 180 / Math.PI).toFixed(2)}deg)">${faces}</i>`).join('');
      const nameW = it.w * cell + 24 - (due ? 22 : 0);
      return `<div class="r3d stairs${down ? ' down' : ''}${it.id === selected ? ' sel' : ''}" data-hroom="${esc(it.id)}" style="${box};--c:${floorColor(it, st)}">
        <div class="stair-run" style="width:${across}px;height:${run}px;--t:${thick}px;transform:translate(-50%, -50%) rotateZ(${DIR_TURN[dir]}deg)">${steps}</div>
        <span class="lbl" title="${esc(it.cat)}"><span class="lbl-t" style="max-width:${Math.max(30, nameW)}px">${esc(it.cat)}</span>${due ? `<b class="${st.overdue ? 'late' : ''}">${due}</b>` : ''}</span>
      </div>`;
    }
    // Plain glowing name (no icon, for the clean hologram look), cut with "…" if wider than the room.
    const maxW = it.w * cell - 2 * g - (due ? 22 : 0);
    // Rooms too small for a readable name show just their due badge (the name appears when tapped).
    const showName = maxW >= 18;
    if (!showName && !due) {
      return `<div class="r3d${it.id === selected ? ' sel' : ''}" data-hroom="${esc(it.id)}" style="${box};--c:${floorColor(it, st)}" title="${esc(it.cat)}">
      <i class="wall wn"></i><i class="wall ws"></i><i class="wall ww"></i><i class="wall we"></i>
    </div>`;
    }
    return `<div class="r3d${it.id === selected ? ' sel' : ''}" data-hroom="${esc(it.id)}" style="${box};--c:${floorColor(it, st)}">
      <i class="wall wn"></i><i class="wall ws"></i><i class="wall ww"></i><i class="wall we"></i>
      <span class="lbl" title="${esc(it.cat)}">${showName ? `<span class="lbl-t" style="max-width:${maxW}px">${esc(it.cat)}</span>` : ''}${due ? `<b class="${st.overdue ? 'late' : ''}">${due}</b>` : ''}</span>
    </div>`;
  }

  function legendHTML() {
    const m = mode();
    if (m === 'colour') return '';
    const item = (c, k) => `<span><i style="background:${c}"></i>${esc(t(k))}</span>`;
    const items = m === 'last'
      ? [item(COL.green, 'lg_recent'), item(COL.lime, 'lg_week'), item(COL.amber, 'lg_2weeks'), item(COL.red, 'lg_long'), item(COL.grey, 'lg_never')]
      : [item(COL.red, 'lg_overdue'), item(COL.amber, 'lg_today'), item(COL.green, 'lg_ok'), item(COL.grey, 'lg_none')];
    return `<div class="h-legend">${items.join('')}</div>`;
  }

  function panelHTML() {
    const it = selected && H().items.find((i) => i.id === selected);
    return it && it.cat ? roomPanelHTML(it) : attentionHTML();
  }

  function roomCardHead(it, st, closeBtn) {
    const { icon, color } = app.roomMeta(it.cat);
    return `<div class="h-card">
      <span class="room-icon" style="--c:${color}">${icon ? esc(icon) : ''}</span>
      <span class="h-card-main"><b>${esc(it.cat)}</b><small>${esc(floorName(it.floor))} · ${esc(statsText(st))}</small></span>
      ${closeBtn ? `<button type="button" class="icon-btn" data-hrename aria-label="${esc(t('renameRoom'))}" title="${esc(t('renameRoom'))}">✏️</button>
      <button type="button" class="icon-btn" data-hclose aria-label="${esc(t('close'))}">✕</button>` : ''}
    </div>`;
  }

  function roomPanelHTML(it) {
    const st = roomStatus(it.cat);
    const tasks = app.db().tasks.filter((x) => !x.done && x.category === it.cat)
      .sort((a, b) => (a.due && b.due ? app.byDue(a, b) : a.due ? -1 : b.due ? 1 : 0));
    return `<section class="section h-panel">
      ${roomCardHead(it, st, true)}
      <button type="button" class="btn h-addtask" data-haddtask>＋ ${esc(t('addTaskHere'))}</button>
      ${tasks.length ? `<ul class="tasks">${tasks.map((x) => app.itemHTML(x, 'room')).join('')}</ul>`
    : `<p class="day-empty">${esc(t('noTasksInRoom'))}</p>`}
    </section>`;
  }

  function attentionHTML() {
    const h = H();
    const seen = new Set();
    const rooms = [];
    for (const it of h.items) {
      if (!it.cat || seen.has(it.cat)) continue;
      seen.add(it.cat);
      rooms.push({ it, st: roomStatus(it.cat) });
    }
    // Overdue first, then due today, then longest since last done (rooms with open tasks).
    const stale = (r) => (r.st.open ? Math.min(999, r.st.days ?? 999) : 0);
    rooms.sort((a, b) => (b.st.overdue - a.st.overdue) || (b.st.dueToday - a.st.dueToday)
      || (stale(b) - stale(a)) || a.it.cat.localeCompare(b.it.cat));
    const unplaced = app.allRooms().filter((n) => !seen.has(n));
    const cards = rooms.map(({ it, st }) => `<button type="button" class="h-room" data-hselect="${esc(it.id)}" style="--c:${statusColor(st)}">
        ${roomCardHead(it, st, false)}<i class="h-dot"></i>
      </button>`).join('');
    return `<section class="section h-panel">
      <div class="section-head"><span>${esc(t('roomOverview'))}</span></div>
      ${cards || `<p class="day-empty">${esc(t('noRoomsPlaced'))}</p>`}
      ${unplaced.length ? `<p class="hint h-unplaced">${esc(t('unplaced', { n: unplaced.length }))}
        <button type="button" class="text-btn" data-hedit>${esc(t('placeThem'))}</button></p>` : ''}
    </section>`;
  }

  /* ---------- view interaction ---------- */

  const scene = () => document.querySelector('#list .scene');
  function applyView() {
    const s = scene();
    if (!s) return;
    s.style.setProperty('--rot', `${rot}deg`);
    s.style.setProperty('--tilt', `${tilt}deg`);
    s.style.setProperty('--zoom', fit * zoom);
  }

  function select(id) {
    selected = selected === id ? null : id;
    app.render();
    const panel = document.querySelector('#list .h-panel');
    if (panel && selected) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /** Re-render and put keyboard focus back on a matching control (the old one was replaced). */
  function renderFocus(sel) {
    app.render();
    const el = sel && document.querySelector(`#list ${sel}`);
    if (el) el.focus({ preventScroll: true });
  }

  /** Handles clicks on Home-tab controls; returns true if it did. */
  function onClick(e) {
    const el = e.target.closest('[data-hlayout],[data-hfloor],[data-hmode],[data-hedit],[data-hview],[data-hselect],[data-hclose],[data-haddtask],[data-hrename]');
    if (!el) return false;
    const d = el.dataset;
    if (d.hlayout) {
      if (d.hlayout === 'empty') { createEmpty(); openEditorDialog(); } else { autoCreate(d.hlayout); renderFocus('[data-hmode]'); app.toast(t('houseCreated'), null, 5000); }
    } else if (d.hfloor) {
      floorSel = d.hfloor; selected = null; renderFocus(`[data-hfloor="${CSS.escape(d.hfloor)}"]`);
    } else if (d.hmode) {
      app.db().settings.houseMode = d.hmode; app.save(); renderFocus(`[data-hmode="${d.hmode}"]`);
    } else if (el.hasAttribute('data-hedit')) openEditorDialog();
    else if (d.hview) {
      if (d.hview === 'left') rot -= 45;
      if (d.hview === 'right') rot += 45;
      if (d.hview === 'in') zoom = Math.min(2.2, zoom * 1.2);
      if (d.hview === 'out') zoom = Math.max(0.45, zoom / 1.2);
      if (d.hview === 'reset') { rot = DEFAULT_ROT; tilt = DEFAULT_TILT; zoom = 1; }
      applyView();
    } else if (d.hselect) {
      select(d.hselect);
      const close = document.querySelector('#list [data-hclose]');
      if (close) close.focus({ preventScroll: true });
    } else if (el.hasAttribute('data-hclose')) {
      const id = selected;
      selected = null;
      renderFocus(`[data-hselect="${CSS.escape(id || '')}"]`);
    } else if (el.hasAttribute('data-haddtask')) app.openEditor();
    else if (el.hasAttribute('data-hrename')) {
      const it = selected && H().items.find((i) => i.id === selected);
      if (it && it.cat) {
        const name = prompt(t('renamePrompt', { r: it.cat }), it.cat);
        if (name !== null && app.renameRoom(it.cat, name)) renderFocus('[data-hrename]');
      }
    }
    return true;
  }

  // Drag the stage to rotate (sideways) and tilt (up/down); a tap selects a room.
  let spin = null;
  const list = document.getElementById('list');
  list.addEventListener('pointerdown', (e) => {
    const stage = e.target.closest('[data-hstage]');
    if (!stage || e.target.closest('button') || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    spin = { id: e.pointerId, x: e.clientX, y: e.clientY, rot, tilt, moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!spin || e.pointerId !== spin.id) return;
    const dx = e.clientX - spin.x;
    const dy = e.clientY - spin.y;
    if (!spin.moved && Math.hypot(dx, dy) < 6) return;
    if (!spin.moved) { const s = scene(); if (s) s.classList.add('dragging'); } // follow the finger without easing
    spin.moved = true;
    rot = spin.rot + dx * 0.45;
    tilt = Math.max(20, Math.min(80, spin.tilt - dy * 0.3));
    applyView();
  });
  const endSpin = (e) => {
    if (!spin || e.pointerId !== spin.id) return;
    const s = spin;
    spin = null;
    const sc = scene();
    if (sc) sc.classList.remove('dragging');
    if (s.moved || e.type !== 'pointerup') return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const room = hit && hit.closest('[data-hroom]');
    if (room) {
      const it = H().items.find((i) => i.id === room.dataset.hroom);
      if (it && it.cat) select(it.id);
    }
  };
  window.addEventListener('pointerup', endSpin);
  window.addEventListener('pointercancel', endSpin);
  list.addEventListener('wheel', (e) => {
    if (!e.target.closest('[data-hstage]')) return;
    e.preventDefault();
    zoom = Math.max(0.45, Math.min(2.2, zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    applyView();
  }, { passive: false });

  /* ---------- automatic setup ---------- */

  /**
   * Make sure a placed room exists in Rooms & categories even if no task uses it (any more) —
   * otherwise it couldn't be renamed or deleted there once its tasks are cleared.
   */
  /**
   * Every staircase is its own "room" (so it can have tasks), and they always stay separate: unnamed
   * ones get "Stairs <floor>", and two staircases never share a name (" 2", " 3" …). A name only
   * counts as taken if another item in the house uses it — an unplaced category with that name
   * (e.g. after "Start over") is reused, so its tasks come back. `avoid` is a name being deleted.
   */
  function nameStairs(avoid) {
    const h = H();
    if (!h || !h.items) return;
    let changed = false;
    const unique = (base, it) => {
      const taken = new Set(h.items.filter((o) => o !== it && o.cat).map((o) => o.cat));
      if (avoid) taken.add(avoid);
      let name = base;
      for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
      return name;
    };
    const seen = new Set();
    for (const it of h.items) {
      if (it.kind !== 'stairs') continue;
      if (!it.cat || seen.has(it.cat)) {
        it.cat = unique(it.cat || `${t('stairs')} ${floorName(it.floor)}`.trim().slice(0, 36), it);
        changed = true;
      }
      seen.add(it.cat);
      ensureRoom(it.cat);
    }
    if (changed) app.save();
  }

  function ensureRoom(name) {
    const db = app.db();
    if (name && !db.rooms[name]) db.rooms[name] = {};
  }

  function createEmpty() {
    const db = app.db();
    db.house = emptyHouse();
    db.house.floors.push({ id: uid(), name: t('f_ground') });
    app.save();
  }

  /** Build floors for a layout and place the user's rooms on them automatically. */
  function autoCreate(key) {
    const db = app.db();
    const kinds = LAYOUTS[key] || LAYOUTS.one;
    const house = emptyHouse();
    const floors = kinds.map((k) => ({ id: uid(), name: t('f_' + k), kind: k }));
    house.floors = floors.map(({ id, name }) => ({ id, name }));
    const floorFor = (type) => {
      const k = (PREFERRED[type] || ['ground']).find((p) => kinds.includes(p)) || (kinds.includes('ground') ? 'ground' : kinds[0]);
      return floors.find((f) => f.kind === k);
    };

    // The user's rooms that are actual rooms (Garden, Finances, Pets … stay off the plan).
    const rooms = app.allRooms().filter((name) => !STAIR_NAME.test(name))
      .map((name) => ({ name, type: kindOf(name) })).filter((r) => r.type);
    // Floors that would stay empty get typical rooms.
    for (const f of floors) {
      if (rooms.some((r) => floorFor(r.type) === f)) continue;
      for (const type of DEFAULTS[f.kind] || []) {
        const name = t('dr_' + type);
        if (!rooms.some((r) => r.name === name)) rooms.push({ name, type, floor: f });
        if (!db.rooms[name]) db.rooms[name] = {};
      }
    }

    // Pack the rooms for several house widths and keep the most compact, square-ish result —
    // a single guessed width can force narrow strips and a needlessly deep house (e.g. 7 × 16).
    rooms.sort((a, b) => (SIZES[b.type][0] * SIZES[b.type][1]) - (SIZES[a.type][0] * SIZES[a.type][1]));
    const roomFloor = (r) => r.floor || floorFor(r.type);
    const pack = (width) => {
      const trial = { w: width, h: MIN_SIZE, floors: house.floors, items: [] };
      // One staircase in the same spot on every floor but the top one (whose landing stays free);
      // in the middle of wide houses, at the edge of narrow ones.
      const stairX = width >= 10 ? Math.floor((width - 2) / 2) : width - 2;
      if (floors.length > 1) {
        floors.forEach((f, i) => {
          trial.items.push({ id: i < floors.length - 1 ? uid() : 'landing', floor: f.id, kind: 'stairs', cat: '', dir: 'S', vert: 'up', x: stairX, y: 0, w: 2, h: 3 });
        });
      }
      let dropped = 0;
      for (const r of rooms) {
        const f = roomFloor(r);
        let [w, h] = SIZES[r.type];
        let spot = findSpot(trial, f.id, w, h);
        if (!spot) { spot = findSpot(trial, f.id, h, w); if (spot) [w, h] = [h, w]; }
        while (!spot && trial.h < MAX_H) {
          trial.h++;
          spot = findSpot(trial, f.id, w, h) || findSpot(trial, f.id, h, w);
          if (spot && !findSpot(trial, f.id, w, h)) [w, h] = [h, w];
        }
        if (!spot) { dropped++; continue; }
        trial.items.push({ id: uid(), floor: f.id, kind: 'room', cat: r.name, x: spot.x, y: spot.y, w, h });
      }
      // Fewer dropped rooms first, then the smaller and squarer house.
      return { trial, score: dropped * 1e6 + trial.w * trial.h + 6 * Math.abs(trial.w - trial.h) };
    };
    let best = null;
    for (let width = 6; width <= 12; width++) {
      const r = pack(width);
      if (!best || r.score < best.score) best = r;
    }
    house.w = best.trial.w;
    house.h = best.trial.h;
    house.items = best.trial.items;
    for (const it of house.items) if (it.cat) ensureRoom(it.cat);
    house.items = house.items.filter((i) => i.id !== 'landing'); // only reserved the space
    db.house = house;
    nameStairs();
    floorSel = 'all';
    selected = null;
    app.save();
  }

  /* ---------- floor plan editor ---------- */

  const dlg = document.getElementById('houseDialog');
  const body = dlg.querySelector('.sheet-body');
  let editFloor = null;
  let editSel = null;
  let picking = false;
  let editMsg = '';   // a message shown inside the editor (toasts would be hidden behind the dialog)

  function openEditorDialog() {
    const h = H();
    if (!h.floors.length) createEmpty();
    editFloor = (floorSel !== 'all' && floorSel) || H().floors[Math.min(1, H().floors.length - 1)].id;
    if (H().floors.length > 1 && floorSel === 'all') {
      // Start on the ground floor when there's a basement.
      const ground = H().floors.find((f) => f.name === t('f_ground'));
      if (ground) editFloor = ground.id;
    }
    editSel = null;
    picking = false;
    dlg.showModal();
    renderEditor();
    body.scrollTop = 0;
  }

  const cellPx = () => {
    const h = H();
    const avail = Math.min(560, (body.clientWidth || 340) - 34);
    return Math.max(10, Math.floor(Math.min(avail / h.w, 460 / h.h))); // shrink rather than overflow
  };

  function overlaps(it) {
    return H().items.some((b) => b !== it && b.floor === it.floor
      && it.x < b.x + b.w && b.x < it.x + it.w && it.y < b.y + b.h && b.y < it.y + it.h);
  }

  /** Plan marker for a staircase: ▲ up / ▼ down, then the way you walk (↓ ← ↑ →). '' for rooms. */
  const stairDir = (it) => (it.kind === 'stairs' ? `${it.vert === 'down' ? '▼' : '▲'}${DIR_ARROW[it.dir || 'S']}` : '');
  const stairDirWords = (it) => (it.kind === 'stairs' ? `${t(it.vert === 'down' ? 'stairsDown' : 'stairsUp')}, ${t('walk_' + (it.dir || 'S'))}` : '');
  const planLabel = (it) => (it.kind === 'stairs' ? `🪜 ${it.cat || t('stairs')}` : `${app.roomMeta(it.cat).icon || ''} ${it.cat}`.trim());

  function planItemHTML(it, cell, ghost) {
    const label = planLabel(it);
    const arrow = stairDir(it);
    const color = app.roomMeta(it.cat || t('stairs')).color;
    const cls = ['pitem', it.kind, it.kind === 'stairs' ? `dir-${it.dir || 'S'}` : '', ghost ? 'ghost' : '', it.id === editSel ? 'sel' : '', !ghost && overlaps(it) ? 'overlap' : ''].filter(Boolean).join(' ');
    // Real items are focusable: Enter/Space selects, arrow keys move, Shift+arrows resize.
    const a11y = ghost ? '' : ` data-pitem="${esc(it.id)}" tabindex="0" role="button" aria-pressed="${it.id === editSel}" aria-label="${esc(`${label} ${stairDirWords(it)}`.trim())}"`;
    // The resize corner never covers most of a small box (so it can still be dragged).
    const hs = Math.max(10, Math.min(22, Math.floor(Math.min(it.w, it.h) * cell * 0.4)));
    return `<div class="${cls}"${a11y} style="left:${it.x * cell}px;top:${it.y * cell}px;width:${it.w * cell}px;height:${it.h * cell}px;--c:${color}">
      ${arrow ? `<b class="pdir" aria-hidden="true">${arrow}</b>` : ''}<span>${esc(label)}</span>${it.id === editSel && !ghost ? `<i class="phandle" data-phandle aria-hidden="true" style="width:${hs}px;height:${hs}px"></i>` : ''}
    </div>`;
  }

  function renderEditor() {
    const h = H();
    if (!h.floors.some((f) => f.id === editFloor)) editFloor = h.floors[0] && h.floors[0].id;
    const fi = h.floors.findIndex((f) => f.id === editFloor);
    const floor = h.floors[fi];
    if (!floor) { closeEditor(); return; }
    const cell = cellPx();
    const below = fi > 0 ? h.items.filter((i) => i.floor === h.floors[fi - 1].id) : [];
    const mine = h.items.filter((i) => i.floor === editFloor);
    const sel = mine.find((i) => i.id === editSel);
    if (!sel) editSel = null;
    const placed = placedCats();
    const unplaced = app.allRooms().filter((n) => !placed.has(n));

    body.innerHTML = `
      <div class="chips h-floors">
        ${h.floors.map((f) => `<button type="button" class="chip-btn${f.id === editFloor ? ' active' : ''}" data-efloor="${esc(f.id)}">${esc(f.name)}</button>`).join('')}
        <button type="button" class="chip-btn" data-eaddfloor>＋ ${esc(t('addFloor'))}</button>
      </div>
      <div class="h-row">
        <label class="field grow"><span>${esc(t('floorName'))}</span><input id="eFloorName" value="${esc(floor.name)}" maxlength="30" autocomplete="off"></label>
        <button type="button" class="icon-btn h-del" data-edelfloor aria-label="${esc(t('deleteFloor'))}" title="${esc(t('deleteFloor'))}">🗑️</button>
      </div>
      <div class="h-size">
        <span>${esc(t('width'))}</span><button type="button" data-esize="w,-1" aria-label="${esc(t('width'))} −">−</button><b>${h.w}</b><button type="button" data-esize="w,1" aria-label="${esc(t('width'))} +">+</button>
        <span>${esc(t('depth'))}</span><button type="button" data-esize="h,-1" aria-label="${esc(t('depth'))} −">−</button><b>${h.h}</b><button type="button" data-esize="h,1" aria-label="${esc(t('depth'))} +">+</button>
        <button type="button" class="btn h-fine" data-efine ${h.w * 2 > MAX_W || h.h * 2 > MAX_H ? 'disabled' : ''}
          title="${esc(t('finerHint'))}">${esc(t('finer'))}</button>
      </div>
      ${selBarHTML(sel)}
      <div class="plan" style="width:${h.w * cell}px;height:${h.h * cell}px;--cell:${cell}px">
        ${below.map((i) => planItemHTML(i, cell, true)).join('')}
        ${mine.map((i) => planItemHTML(i, cell, false)).join('')}
      </div>
      <p class="hint">${esc(t('planHint'))}</p>
      ${editMsg ? `<p class="h-msg" role="alert">${esc(editMsg)}</p>` : ''}
      <div class="btn-row">
        <button type="button" class="btn" data-eaddroom aria-expanded="${picking}">＋ ${esc(t('addRoomHere'))}</button>
        <button type="button" class="btn" data-eaddstairs>🪜 ${esc(t('addStairs'))}</button>
      </div>
      ${picking ? `<div class="h-picker">
        <div class="chips picks">${unplaced.map((n) => { const m = app.roomMeta(n); return `<button type="button" class="chip-btn room-pick" data-epick="${esc(n)}" style="--c:${m.color}">${m.icon ? `${esc(m.icon)} ` : '<i class="dot"></i>'}${esc(n)}</button>`; }).join('')}</div>
        <div class="field"><div class="cl-add">
          <input id="eNewRoom" maxlength="40" placeholder="${esc(t('newRoomName'))}" aria-label="${esc(t('newRoomName'))}" autocomplete="off" enterkeyhint="done">
          <button type="button" class="cl-add-btn" data-epicknew aria-label="${esc(t('addRoomHere'))}">+</button>
        </div></div>
      </div>` : ''}
      ${sel && sel.kind === 'room' ? `<div class="h-selpanel">
        <label class="field"><span>${esc(t('otherRoom'))}</span>
          <select id="eRoomCat">${roomChoices(sel.cat)
    .map((n) => `<option${n === sel.cat ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      </div>` : ''}
      <button type="button" class="text-btn h-startover" data-estartover>${esc(t('startOver'))}</button>`;
  }

  /**
   * The bar right above the plan: name + remove for the selected room, or a hint. It is always there
   * (same height), so selecting a room never shifts the plan or scrolls the editor.
   */
  const selBarLabel = (icon) => `${icon ? `${icon} ` : ''}${t('roomNameLabel')} · ${t('renameShort')}`;

  function selBarHTML(sel) {
    if (!sel) return `<div class="h-selbar empty"><span>${esc(t('selectHint'))}</span></div>`;
    const remove = `<button type="button" class="icon-btn h-del" data-eremove aria-label="${esc(t('removeFromHouse'))}" title="${esc(t('removeFromHouse'))}">🗑️</button>`;
    const rotate = `<button type="button" class="icon-btn h-del" data-erotate aria-label="${esc(t('rotate'))}" title="${esc(t('rotate'))} (R)">⟳</button>`;
    const down = sel.vert === 'down';
    const vert = sel.kind !== 'stairs' ? '' : `<button type="button" class="icon-btn h-del h-vert" data-evert
      aria-label="${esc(`${t(down ? 'stairsDown' : 'stairsUp')} – ${t('vertHint')}`)}" title="${esc(`${t(down ? 'stairsDown' : 'stairsUp')} – ${t('vertHint')}`)}">${down ? '▼' : '▲'}</button>`;
    const { icon, color } = app.roomMeta(sel.cat);
    return `<div class="h-selbar" style="--c:${color}">
      <label class="field grow"><span>${esc(selBarLabel(icon))}</span>
        <input id="eRoomName" value="${esc(sel.cat)}" maxlength="40" autocomplete="off" enterkeyhint="done" aria-describedby="eRenameHint"></label>
      ${vert}${rotate}${remove}
      <span id="eRenameHint" hidden>${esc(t('renameHint'))}</span>
    </div>`;
  }

  /**
   * Turn an item by 90° clockwise around its centre: width and depth swap (kept inside the floor)
   * and a staircase's "up" direction turns with it.
   */
  function rotateItem(it) {
    const h = H();
    if (it.h > h.w || it.w > h.h) { editMsg = t('tooLongToTurn'); return false; } // wouldn't fit turned
    const nw = it.h;
    const nh = it.w;
    // Shift by half the size change, truncated towards zero, so four turns land back where they started.
    it.x = Math.max(0, Math.min(h.w - nw, it.x + Math.trunc((it.w - nw) / 2)));
    it.y = Math.max(0, Math.min(h.h - nh, it.y + Math.trunc((it.h - nh) / 2)));
    it.w = nw;
    it.h = nh;
    if (it.kind === 'stairs') it.dir = DIRS[(DIRS.indexOf(it.dir || 'S') + 1) % 4];
    return true;
  }

  /** Is this name used by a staircase on the plan? (Staircases never share their name.) */
  const usedByStairs = (name) => H().items.some((i) => i.kind === 'stairs' && i.cat === name);
  /** Rooms the "show a different room here" choice offers: all except other staircases' names. */
  const roomChoices = (current) => [...new Set([current, ...app.allRooms()])]
    .filter((n) => n === current || !usedByStairs(n))
    .sort((a, b) => a.localeCompare(b));

  /** Would renaming the selected room to this name show a dialog (merge question or refusal)? */
  function renameWouldMerge(value) {
    const it = H().items.find((i) => i.id === editSel);
    const to = String(value || '').trim().slice(0, 40);
    // Either the merge question or the "staircases stay separate" message would pop up.
    return !!(it && it.cat && to && to !== it.cat && (api.stairConflict(it.cat, to) || app.allRooms().includes(to)));
  }

  /** Rename the selected room everywhere from the editor's name field (patches the DOM, no rebuild). */
  function commitRoomName(input) {
    const it = H().items.find((i) => i.id === editSel);
    if (!it || !it.cat) return;
    const name = app.renameRoom(it.cat, input.value);
    if (!name) { input.value = it.cat; return; } // empty, unchanged or merge cancelled
    // renameRoom already updated the items (cat === name). Refresh every box of this room on the plan —
    // label and colour (after a merge the existing room's colour wins).
    const { icon, color } = app.roomMeta(name);
    body.querySelectorAll('[data-pitem]').forEach((el) => {
      const item = H().items.find((i) => i.id === el.dataset.pitem);
      if (!item || item.cat !== name) return;
      const label = planLabel(item);
      el.querySelector('span').textContent = label;
      el.setAttribute('aria-label', `${label} ${stairDirWords(item)}`.trim());
      el.style.setProperty('--c', color);
    });
    input.value = name;
    // The bar above the plan shows the room's colour and icon too (after a merge they change).
    const bar = body.querySelector('.h-selbar');
    if (bar) {
      bar.style.setProperty('--c', color);
      const lbl = bar.querySelector('.field > span');
      if (lbl) lbl.textContent = selBarLabel(icon);
    }
    const select = body.querySelector('#eRoomCat');
    if (select) {
      select.innerHTML = roomChoices(name).map((n) => `<option${n === name ? ' selected' : ''}>${esc(n)}</option>`).join('');
    }
  }

  /** Is this the top floor of a house with more than one floor? (Stairs there can only lead down.) */
  const topFloorWithBelow = (h, floorId) => h.floors.length > 1 && h.floors[h.floors.length - 1].id === floorId;

  /** Place a new item on the current floor in the first free spot. */
  function place(kind, cat) {
    const h = H();
    // Default sizes are for the normal tile size; after "Finer grid ×2" they grow with the grid.
    const k = h.scale || 1;
    let [w, hh] = (kind === 'stairs' ? [2, 3] : (SIZES[kindOf(cat)] || [3, 2])).map((v) => v * k);
    w = Math.min(w, h.w);
    hh = Math.min(hh, h.h);
    let spot = findSpot(h, editFloor, w, hh) || findSpot(h, editFloor, hh, w);
    if (spot && !findSpot(h, editFloor, w, hh)) [w, hh] = [hh, w];
    if (!spot) { w = 1; hh = 1; spot = findSpot(h, editFloor, 1, 1); }
    if (!spot) { editMsg = t('noFreeSpace'); renderEditor(); return false; }
    const it = { id: uid(), floor: editFloor, kind, cat: cat || '', x: spot.x, y: spot.y, w, h: hh, ...(kind === 'stairs' ? { dir: 'S', vert: topFloorWithBelow(h, editFloor) ? 'down' : 'up' } : {}) };
    h.items.push(it);
    if (kind === 'room') ensureRoom(cat); else nameStairs();
    editSel = it.id;
    picking = false;
    app.save();
    renderEditor();
    return true;
  }

  function addNewRoomFromInput() {
    const input = body.querySelector('#eNewRoom');
    const name = (input && input.value.trim().slice(0, 40)) || '';
    if (name && usedByStairs(name)) { editMsg = t('stairsSeparate'); renderEditor(); return; }
    if (name) place('room', name); // the room is only created if it could be placed
  }

  body.addEventListener('click', (e) => {
    const el = e.target.closest('[data-efloor],[data-eaddfloor],[data-edelfloor],[data-esize],[data-eaddroom],[data-eaddstairs],[data-epick],[data-epicknew],[data-eremove],[data-estartover],[data-erotate],[data-evert],[data-efine]');
    if (!el) return;
    const h = H();
    const d = el.dataset;
    editMsg = '';
    if (d.efloor) { editFloor = d.efloor; editSel = null; picking = false; } else if (el.hasAttribute('data-eaddfloor')) {
      const f = { id: uid(), name: t('f_new', { n: h.floors.length + 1 }) };
      h.floors.push(f);
      editFloor = f.id;
      editSel = null;
    } else if (el.hasAttribute('data-edelfloor')) {
      const n = h.items.filter((i) => i.floor === editFloor && i.kind === 'room').length;
      if (!confirm(t('confirmDeleteFloor', { f: floorName(editFloor), n }))) return;
      h.items = h.items.filter((i) => i.floor !== editFloor);
      h.floors = h.floors.filter((f) => f.id !== editFloor);
      editSel = null;
      if (!h.floors.length) { app.save(); closeEditor(); return; }
    } else if (d.esize) {
      const [dim, step] = d.esize.split(',');
      const max = dim === 'w' ? MAX_W : MAX_H;
      h[dim] = Math.max(MIN_SIZE, Math.min(max, h[dim] + Number(step)));
      // Keep everything inside the (possibly smaller) floor.
      for (const it of h.items) {
        if (dim === 'w') { it.w = Math.min(it.w, h.w); it.x = Math.min(it.x, h.w - it.w); } else { it.h = Math.min(it.h, h.h); it.y = Math.min(it.y, h.h - it.h); }
      }
    } else if (el.hasAttribute('data-erotate')) {
      const it = h.items.find((i) => i.id === editSel);
      if (it) rotateItem(it);
    } else if (el.hasAttribute('data-evert')) {
      const it = h.items.find((i) => i.id === editSel);
      if (it && it.kind === 'stairs') it.vert = it.vert === 'down' ? 'up' : 'down';
    } else if (el.hasAttribute('data-efine')) {
      // Split every tile into 2×2: same layout, twice the detail.
      if (h.w * 2 <= MAX_W && h.h * 2 <= MAX_H) {
        h.w *= 2; h.h *= 2; h.scale = Math.min(8, (h.scale || 1) * 2);
        for (const it of h.items) { it.x *= 2; it.y *= 2; it.w *= 2; it.h *= 2; }
      }
    } else if (el.hasAttribute('data-eaddroom')) { picking = !picking; } else if (el.hasAttribute('data-eaddstairs')) { place('stairs'); return; } else if (d.epick) { if (usedByStairs(d.epick)) { editMsg = t('stairsSeparate'); } else { place('room', d.epick); return; } } else if (el.hasAttribute('data-epicknew')) { addNewRoomFromInput(); return; } else if (el.hasAttribute('data-eremove')) {
      h.items = h.items.filter((i) => i.id !== editSel);
      editSel = null;
    } else if (el.hasAttribute('data-estartover')) {
      if (!confirm(t('confirmStartOver'))) return;
      app.db().house = emptyHouse();
      app.save();
      closeEditor();
      return;
    }
    app.save();
    renderEditor();
    // The redraw replaces the buttons: keep keyboard focus on the one just used.
    const again = ['data-evert', 'data-erotate'].find((a) => el.hasAttribute(a));
    if (again) { const b = body.querySelector(`[${again}]`); if (b) b.focus({ preventScroll: true }); }
  });

  // Floor names are saved while typing, without rebuilding the editor around the focused field
  // (a rebuild would lose the text or swallow the next tap).
  body.addEventListener('input', (e) => {
    if (e.target.id !== 'eFloorName') return;
    const f = H().floors.find((x) => x.id === editFloor);
    const v = e.target.value.trim().slice(0, 30);
    if (!f || !v) return;
    f.name = v;
    app.save();
    const chip = body.querySelector(`[data-efloor="${CSS.escape(editFloor)}"]`);
    if (chip) chip.textContent = v;
  });
  body.addEventListener('change', (e) => {
    if (e.target.id === 'eRoomName') { commitRoomName(e.target); return; }
    if (e.target.id !== 'eRoomCat') return;
    const it = H().items.find((i) => i.id === editSel);
    if (it && usedByStairs(e.target.value)) { alert(t('stairsSeparate')); renderEditor(); return; }
    if (it) { it.cat = e.target.value; ensureRoom(it.cat); }
    app.save();
    renderEditor();
  });
  body.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'eNewRoom') { e.preventDefault(); addNewRoomFromInput(); return; }
    if (e.key === 'Enter' && e.target.id === 'eRoomName') { e.preventDefault(); e.target.blur(); return; }
    if (e.key === 'Enter' && e.target.id === 'eFloorName') { e.preventDefault(); e.target.blur(); return; }
    // Keyboard editing of plan items.
    const el = e.target.closest && e.target.closest('[data-pitem]');
    if (!el) return;
    const it = H().items.find((i) => i.id === el.dataset.pitem);
    if (!it) return;
    const h = H();
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Enter' || e.key === ' ') {
      editSel = editSel === it.id ? null : it.id;
    } else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      editSel = it.id;
      rotateItem(it);
    } else if (step) {
      editSel = it.id;
      if (e.shiftKey) {
        it.w = Math.max(1, Math.min(h.w - it.x, it.w + step[0]));
        it.h = Math.max(1, Math.min(h.h - it.y, it.h + step[1]));
      } else {
        it.x = Math.max(0, Math.min(h.w - it.w, it.x + step[0]));
        it.y = Math.max(0, Math.min(h.h - it.h, it.y + step[1]));
      }
    } else return;
    e.preventDefault();
    app.save();
    renderEditor();
    const again = body.querySelector(`[data-pitem="${CSS.escape(it.id)}"]`);
    if (again) again.focus();
  });

  // Drag rooms on the plan to move them; drag the corner handle to resize. Snaps to the grid.
  let pdrag = null;
  body.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('[data-pitem]');
    if (!el || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const active = document.activeElement;
    if (active && (active.id === 'eRoomName' || active.id === 'eFloorName')) {
      // Save a pending name first. If that asks "merge into the existing room?", the dialog takes
      // the rest of this press, so don't also start dragging the tapped room.
      const asks = active.id === 'eRoomName' && renameWouldMerge(active.value);
      active.blur();
      if (asks) return;
    }
    const it = H().items.find((i) => i.id === el.dataset.pitem);
    if (!it) return;
    e.preventDefault();
    pdrag = {
      it, el, id: e.pointerId, x0: e.clientX, y0: e.clientY, orig: { x: it.x, y: it.y, w: it.w, h: it.h },
      resize: !!e.target.closest('[data-phandle]'), cell: cellPx(), moved: false,
    };
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  body.addEventListener('pointermove', (e) => {
    if (!pdrag || e.pointerId !== pdrag.id) return;
    const { it, el, orig, cell } = pdrag;
    const h = H();
    const dx = Math.round((e.clientX - pdrag.x0) / cell);
    const dy = Math.round((e.clientY - pdrag.y0) / cell);
    if (dx || dy) pdrag.moved = true;
    if (pdrag.resize) {
      it.w = Math.max(1, Math.min(h.w - it.x, orig.w + dx));
      it.h = Math.max(1, Math.min(h.h - it.y, orig.h + dy));
    } else {
      it.x = Math.max(0, Math.min(h.w - it.w, orig.x + dx));
      it.y = Math.max(0, Math.min(h.h - it.h, orig.y + dy));
    }
    el.style.left = `${it.x * cell}px`;
    el.style.top = `${it.y * cell}px`;
    el.style.width = `${it.w * cell}px`;
    el.style.height = `${it.h * cell}px`;
  });
  const endPlanDrag = (e) => {
    if (!pdrag || e.pointerId !== pdrag.id) return;
    const d = pdrag;
    pdrag = null;
    if (!d.moved) editSel = editSel === d.it.id && !d.resize ? null : d.it.id;
    else editSel = d.it.id;
    app.save();
    renderEditor();
  };
  body.addEventListener('pointerup', endPlanDrag);
  body.addEventListener('pointercancel', endPlanDrag);

  /** Close the editor and redraw the Home tab right away (the 'close' event can arrive late). */
  function closeEditor() {
    if (dlg.open) dlg.close();
    pdrag = null;
    app.render();
  }
  dlg.addEventListener('close', () => { pdrag = null; app.render(); });
  // "Fertig" and taps on the backdrop close the dialog via the app's shared handler (registered
  // earlier, so it has already run): redraw here too instead of waiting for the 'close' event.
  dlg.addEventListener('click', (e) => {
    if (!dlg.open && (e.target === dlg || e.target.closest('[data-close]'))) closeEditor();
  });

  /* ---------- hooks for the rest of the app ---------- */

  const api = {
    viewHTML,
    subtitle,
    onClick,
    /** Room of the selected house room — default category for a new task. */
    selectedCat: () => { const it = selected && H().items.find((i) => i.id === selected); return (it && it.cat) || ''; },
    renameCat(from, to) { for (const it of H().items) if (it.cat === from) it.cat = to; },
    /** A deleted room leaves the plan; a staircase stays (it's part of the house) and gets a fresh name. */
    removeCat(name) {
      const h = H();
      h.items = h.items.filter((it) => it.kind === 'stairs' || it.cat !== name);
      for (const it of h.items) if (it.kind === 'stairs' && it.cat === name) it.cat = '';
      nameStairs(name);
    },
    /** Name unnamed staircases (older data) so each has its own tasks; call once at startup. */
    init: () => nameStairs(),
    /**
     * Would renaming `from` to `to` join a staircase with another item (and so mix their tasks)?
     * Staircases always stay separate, so such renames are refused.
     */
    stairConflict(from, to) {
      const items = H().items;
      const usedByStairs = (n) => items.some((i) => i.kind === 'stairs' && i.cat === n);
      const usedByAny = (n) => items.some((i) => i.cat === n);
      return !!to && to !== from && (usedByStairs(to) || (usedByStairs(from) && usedByAny(to)));
    },
    isDragging: () => !!(spin && spin.moved) || !!pdrag,
  };
  return api;
}
