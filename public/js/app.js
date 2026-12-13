import { api, live } from './api.js';
import { esc, icon, ring, duration, relDays, startOfDay, addDays } from './util.js';
import { renderWeek, afterWeek } from './views/week.js';
import { renderCourses } from './views/courses.js';
import { renderExams } from './views/exams.js';
import { renderSettings, bindSettings } from './views/settings.js';
import { renderDrawer } from './drawer.js';

export const store = {
  data: null,
  view: (location.hash.slice(1) || 'week'),
  weekOffset: 0,
  drawer: null, // { type: 'session'|'unit'|'class', id }
  calScroll: null,
  openSubjects: new Set(),
};

const VIEWS = {
  week: { title: 'Planner', icon: 'calendar', render: renderWeek, after: afterWeek },
  courses: { title: 'Courses', icon: 'book', render: renderCourses },
  exams: { title: 'Exams & time off', icon: 'target', render: renderExams },
  settings: { title: 'Settings', icon: 'settings', render: renderSettings, after: bindSettings },
};

const $ = (s) => document.querySelector(s);
let pendingRender = false;

// ------------------------------------------------------------------ toasts

export function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${icon(kind === 'error' ? 'x' : 'check', 15)}<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); }, kind === 'error' ? 5000 : 2600);
}

export async function run(promise, okMsg) {
  try {
    const data = await promise;
    if (data && data.settings) apply(data);
    if (okMsg) toast(okMsg);
    return data;
  } catch (err) {
    toast(err.message, 'error');
    return null;
  }
}

export function apply(data) {
  store.data = data;
  render();
}

// ------------------------------------------------------------------ chrome

function isEditing() {
  const a = document.activeElement;
  return a && a.closest('#view') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'button';
}

function renderSidebar() {
  const d = store.data;
  const nav = Object.entries(VIEWS).map(([key, v]) => `
    <button class="nav-item ${store.view === key ? 'active' : ''}" data-action="nav" data-view="${key}">
      ${icon(v.icon, 18)}<span>${v.title}</span>
    </button>`).join('');
  let stats = '';
  if (d) {
    const s = d.stats;
    const pct = s.weekPlannedMinutes ? s.weekDoneMinutes / s.weekPlannedMinutes : 0;
    const mastered = d.units.filter((u) => u.mastery === 1).length;
    stats = `
      <div class="side-card week-ring">
        <div class="ring-wrap">${ring(pct, 64, 6, 'url(#gradRing)')}<span>${Math.round(pct * 100)}%</span></div>
        <div>
          <div class="side-label">This week</div>
          <div class="side-value">${duration(s.weekDoneMinutes)} <small>/ ${duration(s.weekPlannedMinutes)}</small></div>
        </div>
      </div>
      <div class="side-pills">
        <div class="pill-stat" title="Days in a row with at least one session done">${icon('flame', 15)}<b>${s.streak}</b><span>day streak</span></div>
        <div class="pill-stat" title="Sessions done over the last 14 days">${icon('check', 15)}<b>${s.completion === null ? '—' : `${Math.round(s.completion * 100)}%`}</b><span>on time</span></div>
        <div class="pill-stat" title="Chapters with a fully ticked checklist">${icon('cap', 15)}<b>${mastered}/${d.units.length}</b><span>mastered</span></div>
      </div>`;
  }
  let sync = '';
  if (d) {
    const tt = d.timetable;
    const ttOk = tt.sources.length ? tt.sources.every((s) => s.ok) : tt.uploaded;
    const ttText = tt.sources.length
      ? (tt.fetchedAt ? `Synced ${relTime(tt.fetchedAt, d.now)}` : 'Not synced yet')
      : (tt.uploaded ? 'From uploaded file' : 'No timetable');
    sync = `
      <div class="sync">
        <button class="sync-row" data-action="refresh-timetable" title="Refresh the timetable now">
          <span class="dot ${ttOk ? 'ok' : (tt.sources.length || tt.uploaded ? 'warn' : 'off')}"></span>
          <span class="sync-text"><b>Timetable</b><small>${esc(ttText)}</small></span>
          ${icon('refresh', 14, d.refreshing ? 'spin' : '')}
        </button>
        <button class="sync-row" data-action="rescan" title="Re-read the vault now">
          <span class="dot ${d.vault.ok ? 'ok' : 'off'}"></span>
          <span class="sync-text"><b>Obsidian</b><small>${d.vault.ok ? `${esc(d.vault.name)} · ${d.vault.count} chapters` : 'Not connected'}</small></span>
          ${icon('refresh', 14)}
        </button>
      </div>`;
  }
  $('#sidebar').innerHTML = `
    <div class="brand">
      <div class="logo">${logo()}</div>
      <div><div class="brand-name">Cadence</div><div class="brand-sub">study planner</div></div>
    </div>
    <nav class="nav">${nav}</nav>
    <div class="side-fill"></div>
    ${stats}
    ${sync}`;
}

function relTime(ms, now) {
  const m = Math.round((now - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return relDays(ms, now);
}

function logo() {
  return `<svg width="34" height="34" viewBox="0 0 32 32"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bd93f9"/><stop offset="1" stop-color="#ff79c6"/></linearGradient></defs>
    <rect width="32" height="32" rx="9" fill="url(#lg)"/>
    <path d="M9 21.5V15M14 21.5V10.5M19 21.5V13M24 21.5V17.5" stroke="#282a36" stroke-width="3" stroke-linecap="round"/></svg>`;
}

function renderTopbar() {
  const d = store.data;
  const v = VIEWS[store.view];
  let center = '';
  if (store.view === 'week' && d) {
    const ws = addDays(startOfWeekLocal(Date.now()), store.weekOffset * 7);
    const we = addDays(ws, 6);
    const f = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
    center = `
      <div class="week-nav">
        <button class="icon-btn" data-action="week-prev" title="Previous week">${icon('left', 18)}</button>
        <button class="btn ghost sm" data-action="week-today" ${store.weekOffset === 0 ? 'disabled' : ''}>Today</button>
        <button class="icon-btn" data-action="week-next" title="Next week">${icon('right', 18)}</button>
        <span class="week-range">${f.format(ws)} – ${f.format(we)} <small>${new Date(we).getFullYear()}</small></span>
      </div>`;
  }
  const hour = new Date().getHours();
  const hello = hour < 5 ? 'Late night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  $('#topbar').innerHTML = `
    <div class="title">
      <h1>${v.title}</h1>
      <span class="subtitle">${hello} · ${new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</span>
    </div>
    ${center}
    <div class="actions">
      <button class="btn ghost" data-action="pause" title="Move everything left today to later days">${icon('coffee', 16)}<span>Done for today</span></button>
      <button class="btn primary" data-action="replan" title="Rebuild the plan now">${icon('sparkles', 16)}<span>Replan</span></button>
    </div>`;
}

function startOfWeekLocal(ms) {
  const d = new Date(ms);
  return startOfDay(addDays(ms, -((d.getDay() + 6) % 7)));
}

export function render() {
  if (!store.data) return;
  renderSidebar();
  renderTopbar();
  renderDrawerNow();
  if (isEditing()) { pendingRender = true; return; }
  pendingRender = false;
  const v = VIEWS[store.view] || VIEWS.week;
  const view = $('#view');
  const cal = view.querySelector('.cal-body');
  if (cal) store.calScroll = cal.scrollTop;
  view.dataset.view = store.view;
  view.innerHTML = v.render(store);
  v.after?.(view, store);
}

function renderDrawerNow() {
  const el = $('#drawer');
  const html = store.drawer ? renderDrawer(store) : '';
  el.classList.toggle('open', !!html);
  $('#scrim').classList.toggle('open', !!html);
  if (html) el.innerHTML = html;
}

// ------------------------------------------------------------------ actions

const actions = {
  nav: (el) => { store.view = el.dataset.view; location.hash = store.view; store.drawer = null; render(); },
  'week-prev': () => { store.weekOffset--; render(); },
  'week-next': () => { store.weekOffset++; render(); },
  'week-today': () => { store.weekOffset = 0; store.calScroll = null; render(); },
  replan: () => run(api.replan(), 'Plan rebuilt'),
  pause: () => run(api.pause(), 'Enjoy your evening: the rest of today moved to later days'),
  'refresh-timetable': () => run(api.refreshTimetable(), 'Timetable refreshed'),
  rescan: () => run(api.rescan(), 'Vault re-read'),
  'session-done': (el) => run(api.session(el.dataset.id, { status: 'done' }), 'Nice work! Marked as done'),
  'session-skip': (el) => run(api.session(el.dataset.id, { status: 'skipped' }), 'Skipped: it will come back in another slot'),
  'session-undo': (el) => run(api.session(el.dataset.id, { status: 'planned' })),
  'session-pin': (el) => run(api.session(el.dataset.id, { pinned: el.dataset.pinned !== 'true' })),
  'open-session': (el) => { store.drawer = { type: 'session', id: el.dataset.id }; renderDrawerNow(); },
  'open-unit': (el) => { store.drawer = { type: 'unit', id: el.dataset.id }; renderDrawerNow(); },
  'open-class': (el) => { store.drawer = { type: 'class', id: el.dataset.id }; renderDrawerNow(); },
  'close-drawer': () => { store.drawer = null; renderDrawerNow(); },
  'check-item': (el) => run(api.check(el.dataset.unit, Number(el.dataset.line), el.dataset.text, el.dataset.checked !== 'true')),
  difficulty: (el) => run(api.subject(el.dataset.subject, { difficulty: Number(el.dataset.value) })),
  'toggle-subject': (el) => run(api.subject(el.dataset.subject, { enabled: el.dataset.enabled !== 'true' })),
  'expand-subject': (el) => {
    const k = el.dataset.subject;
    if (store.openSubjects.has(k)) store.openSubjects.delete(k); else store.openSubjects.add(k);
    render();
  },
  'delete-exam': (el) => run(api.deleteExam(el.dataset.id), 'Exam removed'),
  'delete-busy': (el) => run(api.deleteBusy(el.dataset.id), 'Removed'),
  'remove-upload': () => run(api.removeUpload(), 'Uploaded timetable removed'),
  'ignore-event': (el) => run(api.ignoreEvent(el.dataset.id, el.dataset.ignored !== 'true'), el.dataset.ignored !== 'true' ? 'Marked as free: study can be planned here' : 'Counted as busy again'),
  goto: (el) => { store.view = el.dataset.view; location.hash = store.view; render(); },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  e.preventDefault();
  e.stopPropagation();
  fn(el, e);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && store.drawer) { store.drawer = null; renderDrawerNow(); }
  if (isEditing() || e.target.closest('input, textarea, select')) return;
  if (store.view === 'week' && e.key === 'ArrowLeft') actions['week-prev']();
  if (store.view === 'week' && e.key === 'ArrowRight') actions['week-next']();
  if (e.key === 't' && store.view === 'week') actions['week-today']();
});

document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const f = Object.fromEntries(new FormData(form));
  if (form.dataset.form === 'exam') {
    const [y, m, day] = f.date.split('-').map(Number);
    const [h, mi] = f.time.split(':').map(Number);
    run(api.addExam({ subject: f.subject, title: f.title, date: new Date(y, m - 1, day, h, mi).getTime() }), 'Exam added: plan updated');
  } else if (form.dataset.form === 'busy') {
    if (f.kind === 'weekly') {
      run(api.addBusy({ kind: 'weekly', title: f.title, weekday: Number(f.weekday), start: f.start, end: f.end }), 'Added: plan updated');
    } else {
      const [y, m, day] = f.date.split('-').map(Number);
      const at = (t) => { const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, day, h, mi).getTime(); };
      run(api.addBusy({ kind: 'once', title: f.title, start: at(f.start), end: at(f.end) }), 'Added: plan updated');
    }
  }
});

document.addEventListener('change', (e) => {
  const kw = e.target.closest('[data-subject-keywords]');
  if (kw) {
    run(api.subject(kw.dataset.subjectKeywords, { keywords: kw.value.split(',').map((x) => x.trim()).filter(Boolean) }), 'Keywords saved');
    return;
  }
  if (e.target.name === 'kind' && e.target.closest('[data-form="busy"]')) {
    const form = e.target.closest('form');
    const once = e.target.value === 'once';
    form.querySelector('.weekly-only').hidden = once;
    form.querySelector('.once-only').hidden = !once;
  }
});

document.addEventListener('focusout',() => setTimeout(() => { if (pendingRender && !isEditing()) render(); }, 50));

window.addEventListener('hashchange', () => {
  const v = location.hash.slice(1);
  if (VIEWS[v] && v !== store.view) { store.view = v; render(); }
});

// ------------------------------------------------------------------ boot

async function load() {
  try {
    apply(await api.state());
  } catch (err) {
    $('#view').innerHTML = `<div class="empty"><h2>Cannot reach the planner</h2><p>${esc(err.message)}</p></div>`;
  }
}

if (!VIEWS[store.view]) store.view = 'week';
const weekParam = Number(new URLSearchParams(location.search).get('week'));
if (Number.isInteger(weekParam)) store.weekOffset = weekParam;
if (window.cadence?.desktop) {
  document.body.classList.add('desktop');
  window.cadence.onOpenSession((id) => {
    store.view = 'week';
    location.hash = 'week';
    store.drawer = { type: 'session', id };
    render();
  });
}
load();
live(load);
setInterval(() => { if (store.data && !isEditing()) { store.data.now = Date.now(); render(); } }, 60000);
