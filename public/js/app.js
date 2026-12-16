import { api, live } from './api.js';
import { esc, icon, ring, duration, relDays, startOfDay, addDays, refreshFormats, fmt } from './util.js';
import { t, setLang, getLang } from './i18n.js';
import { renderWeek, afterWeek } from './views/week.js';
import { renderCourses } from './views/courses.js';
import { renderExams } from './views/exams.js';
import { renderStats } from './views/stats.js';
import { renderSettings, bindSettings } from './views/settings.js';
import { renderDrawer } from './drawer.js';
import { renderFocus, tickFocus, chime } from './focus.js';

export const store = {
  data: null,
  view: (location.hash.slice(1) || 'week'),
  weekOffset: 0,
  drawer: null, // { type: 'session'|'unit'|'class', id }
  calScroll: null,
  openSubjects: new Set(),
  statsRange: 30,
  focusMin: false, // focus timer minimised to a pill
  breakUntil: null,
  dragging: false,
  update: null,
  version: '',
};

const VIEWS = {
  week: { title: 'Planner', icon: 'calendar', render: renderWeek, after: (root, s) => afterWeek(root, s, { onMove: moveSession }) },
  courses: { title: 'Courses', icon: 'book', render: renderCourses },
  exams: { title: 'Exams & time off', icon: 'target', render: renderExams },
  stats: { title: 'Statistics', icon: 'chart', render: renderStats },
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
  applyLook(data.settings);
  render();
}

// Theme and language come from the settings; remember the theme for the next start.
function applyLook(s) {
  const root = document.documentElement;
  if (root.dataset.theme !== s.theme) {
    root.dataset.theme = s.theme;
    try { localStorage.setItem('cadence-theme', s.theme); } catch { /* ignore */ }
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', s.theme === 'light' ? 'light' : 'dark');
    window.cadence?.setTheme?.(s.theme);
  }
  if (getLang() !== s.language) {
    setLang(s.language);
    refreshFormats();
  }
}

// ------------------------------------------------------------------ chrome

function isEditing() {
  const a = document.activeElement;
  return a && a.closest('#view') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'button' && a.type !== 'radio';
}

function renderSidebar() {
  const d = store.data;
  const nav = Object.entries(VIEWS).map(([key, v]) => `
    <button class="nav-item ${store.view === key ? 'active' : ''}" data-action="nav" data-view="${key}">
      ${icon(v.icon, 18)}<span>${t(v.title)}</span>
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
          <div class="side-label">${t('This week')}</div>
          <div class="side-value">${duration(s.weekDoneMinutes)} <small>/ ${duration(s.weekPlannedMinutes)}</small></div>
        </div>
      </div>
      <div class="side-pills">
        <div class="pill-stat" title="${t('Days in a row with at least one session done')}">${icon('flame', 15)}<b>${s.streak}</b><span>${t('day streak')}</span></div>
        <div class="pill-stat" title="${t('Sessions done over the last 14 days')}">${icon('check', 15)}<b>${s.completion === null ? '—' : `${Math.round(s.completion * 100)}%`}</b><span>${t('on time')}</span></div>
        <div class="pill-stat" title="${t('Chapters with a fully ticked checklist')}">${icon('cap', 15)}<b>${mastered}/${d.units.length}</b><span>${t('mastered')}</span></div>
      </div>`;
  }
  let sync = '';
  if (d) {
    const tt = d.timetable;
    const ttOk = tt.sources.length ? tt.sources.every((s) => s.ok) : tt.uploaded;
    const ttText = tt.sources.length
      ? (tt.fetchedAt ? t('Synced {when}', { when: relTime(tt.fetchedAt, d.now) }) : t('Not synced yet'))
      : (tt.uploaded ? t('From uploaded file') : t('No timetable'));
    sync = `
      <div class="sync">
        <button class="sync-row" data-action="refresh-timetable" title="${t('Refresh the timetable now')}">
          <span class="dot ${ttOk ? 'ok' : (tt.sources.length || tt.uploaded ? 'warn' : 'off')}"></span>
          <span class="sync-text"><b>${t('Timetable')}</b><small>${esc(ttText)}</small></span>
          ${icon('refresh', 14, d.refreshing ? 'spin' : '')}
        </button>
        <button class="sync-row" data-action="rescan" title="${t('Re-read the vault now')}">
          <span class="dot ${d.vault.ok ? 'ok' : 'off'}"></span>
          <span class="sync-text"><b>Obsidian</b><small>${d.vault.ok ? `${esc(d.vault.name)} · ${t('{n} chapters', { n: d.vault.count })}` : t('Not connected')}</small></span>
          ${icon('refresh', 14)}
        </button>
      </div>`;
  }
  const up = store.update?.available ? `
    <button class="update-card" data-action="update-install">
      ${icon('download', 16)}<span><b>${t('Cadence {v} is available', { v: esc(store.update.version) })}</b><small>${t(store.update.installLabel || 'Install')}</small></span>
    </button>` : '';
  $('#sidebar').innerHTML = `
    <div class="brand">
      <div class="logo">${logo()}</div>
      <div><div class="brand-name">Cadence</div><div class="brand-sub">${t('study planner')}</div></div>
    </div>
    <nav class="nav">${nav}</nav>
    <div class="side-fill"></div>
    ${up}
    ${stats}
    ${sync}`;
}

function relTime(ms, now) {
  const m = Math.round((now - ms) / 60000);
  if (m < 1) return t('just now');
  if (m < 60) return t('{n} min ago', { n: m });
  if (m < 1440) return t('{n} h ago', { n: Math.round(m / 60) });
  return relDays(ms, now);
}

function logo() {
  return `<svg width="34" height="34" viewBox="0 0 32 32"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--logo-a)"/><stop offset="1" style="stop-color:var(--logo-b)"/></linearGradient></defs>
    <rect width="32" height="32" rx="9" fill="url(#lg)"/>
    <path d="M9 21.5V15M14 21.5V10.5M19 21.5V13M24 21.5V17.5" stroke="var(--logo-ink)" stroke-width="3" stroke-linecap="round"/></svg>`;
}

function renderTopbar() {
  const d = store.data;
  const v = VIEWS[store.view];
  let center = '';
  if (store.view === 'week' && d) {
    const ws = addDays(startOfWeekLocal(Date.now()), store.weekOffset * 7);
    const we = addDays(ws, 6);
    center = `
      <div class="week-nav">
        <button class="icon-btn" data-action="week-prev" title="${t('Previous week')}">${icon('left', 18)}</button>
        <button class="btn ghost sm" data-action="week-today" ${store.weekOffset === 0 ? 'disabled' : ''}>${t('Today')}</button>
        <button class="icon-btn" data-action="week-next" title="${t('Next week')}">${icon('right', 18)}</button>
        <span class="week-range">${fmt.dayMonth.format(ws)} – ${fmt.dayMonth.format(we)} <small>${new Date(we).getFullYear()}</small></span>
      </div>`;
  }
  const hour = new Date().getHours();
  const hello = hour < 5 ? t('Late night') : hour < 12 ? t('Good morning') : hour < 18 ? t('Good afternoon') : t('Good evening');
  $('#topbar').innerHTML = `
    <div class="title">
      <h1>${t(v.title)}</h1>
      <span class="subtitle">${hello} · ${fmt.full.format(new Date())}</span>
    </div>
    ${center}
    <div class="actions">
      <button class="btn ghost" data-action="pause" title="${t('Move everything left today to later days')}">${icon('coffee', 16)}<span>${t('Done for today')}</span></button>
      <button class="btn primary" data-action="replan" title="${t('Rebuild the plan now')}">${icon('sparkles', 16)}<span>${t('Replan')}</span></button>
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
  renderFocusNow();
  if (store.dragging) { pendingRender = true; return; }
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

function renderFocusNow() {
  const el = $('#focus');
  const { html, mode } = renderFocus(store);
  el.className = `focus ${mode}`;
  el.innerHTML = html;
}

async function moveSession(id, start, end) {
  const data = await run(api.move(id, start, end));
  if (data) toast(t('Moved to {when}. It stays there when the plan changes.', { when: fmt.dateTime.format(start) }));
}

// ------------------------------------------------------------------ actions

const actions = {
  nav: (el) => { store.view = el.dataset.view; location.hash = store.view; store.drawer = null; render(); },
  'week-prev': () => { store.weekOffset--; render(); },
  'week-next': () => { store.weekOffset++; render(); },
  'week-today': () => { store.weekOffset = 0; store.calScroll = null; render(); },
  replan: () => run(api.replan(), t('Plan rebuilt')),
  pause: () => run(api.pause(), t('Enjoy your evening: the rest of today moved to later days')),
  'refresh-timetable': () => run(api.refreshTimetable(), t('Timetable refreshed')),
  rescan: () => run(api.rescan(), t('Vault re-read')),
  'session-done': (el) => run(api.session(el.dataset.id, { status: 'done' }), t('Nice work! Marked as done')),
  'session-skip': (el) => run(api.session(el.dataset.id, { status: 'skipped' }), t('Skipped: it will come back in another slot')),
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
  'delete-exam': (el) => run(api.deleteExam(el.dataset.id), t('Exam removed')),
  'delete-busy': (el) => run(api.deleteBusy(el.dataset.id), t('Removed')),
  'remove-upload': () => run(api.removeUpload(), t('Uploaded timetable removed')),
  'ignore-event': (el) => run(api.ignoreEvent(el.dataset.id, el.dataset.ignored !== 'true'), el.dataset.ignored !== 'true' ? t('Marked as free: study can be planned here') : t('Counted as busy again')),
  goto: (el) => { store.view = el.dataset.view; location.hash = store.view; store.drawer = null; render(); },
  'exam-suggestion': (el) => run(api.examSuggestion(el.dataset.id, el.dataset.accept === 'true'), el.dataset.accept === 'true' ? t('Exam added: plan updated') : null),
  'apply-extra': (el) => {
    const n = Number(el.dataset.minutes);
    const s = store.data.settings;
    run(api.settings({ maxMinutesClassDay: s.maxMinutesClassDay + n, maxMinutesFreeDay: s.maxMinutesFreeDay + n, maxPerSubjectPerDay: s.maxPerSubjectPerDay + 1 }),
      t('Daily limits raised by {n} min: plan updated', { n }));
  },
  'set-theme': (el) => run(api.settings({ theme: el.dataset.theme })),
  'stats-range': (el) => { store.statsRange = Number(el.dataset.range); render(); },
  // focus timer
  'focus-start': async (el) => {
    store.focusMin = false;
    store.breakUntil = null;
    store.drawer = null;
    await run(api.focus('start', el.dataset.id));
  },
  'focus-open': () => { store.focusMin = false; store.drawer = null; render(); },
  'focus-expand': () => { store.focusMin = false; renderFocusNow(); },
  'focus-minimise': () => { store.focusMin = true; renderFocusNow(); },
  'focus-pause': () => run(api.focus('pause')),
  'focus-resume': () => run(api.focus('resume')),
  'focus-finish': () => finishFocus(false),
  'focus-cancel': () => { store.focusMin = false; run(api.focus('cancel'), t('Timer stopped. The session is still planned.')); },
  'break-end': () => { store.breakUntil = null; renderFocusNow(); },
  // updates (desktop only)
  'update-check': async () => {
    store.update = await window.cadence.update.check();
    render();
    if (store.update && !store.update.available && !store.update.error) toast(t('You have the latest version'));
  },
  'update-install': async () => {
    toast(t('Downloading the update…'));
    const r = await window.cadence.update.install();
    if (r?.error) toast(r.error, 'error');
    else if (r?.message) toast(t(r.message));
  },
};

async function finishFocus(auto) {
  const breakMin = store.data.settings.breakMinutes || 0;
  const data = await run(api.focus('finish'), auto ? null : t('Nice work! Marked as done'));
  if (!data) return;
  if (breakMin > 0) {
    store.breakUntil = Date.now() + breakMin * 60000;
    store.focusMin = false;
  }
  renderFocusNow();
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  if (el.type !== 'radio') e.preventDefault();
  e.stopPropagation();
  fn(el, e);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && store.drawer) { store.drawer = null; renderDrawerNow(); return; }
  if (e.key === 'Escape' && (store.data?.focus || store.breakUntil) && !store.focusMin) { actions['focus-minimise'](); return; }
  if (isEditing() || e.target.closest('input, textarea, select')) return;
  if (e.key === ' ' && store.data?.focus && !store.focusMin) { e.preventDefault(); actions[store.data.focus.runningSince ? 'focus-pause' : 'focus-resume'](); return; }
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
    run(api.addExam({ subject: f.subject, title: f.title, date: new Date(y, m - 1, day, h, mi).getTime() }), t('Exam added: plan updated'));
  } else if (form.dataset.form === 'busy') {
    if (f.kind === 'weekly') {
      run(api.addBusy({ kind: 'weekly', title: f.title, weekday: Number(f.weekday), start: f.start, end: f.end }), t('Added: plan updated'));
    } else {
      const [y, m, day] = f.date.split('-').map(Number);
      const at = (x) => { const [h, mi] = x.split(':').map(Number); return new Date(y, m - 1, day, h, mi).getTime(); };
      run(api.addBusy({ kind: 'once', title: f.title, start: at(f.start), end: at(f.end) }), t('Added: plan updated'));
    }
  }
});

document.addEventListener('change', (e) => {
  const kw = e.target.closest('[data-subject-keywords]');
  if (kw) {
    run(api.subject(kw.dataset.subjectKeywords, { keywords: kw.value.split(',').map((x) => x.trim()).filter(Boolean) }), t('Keywords saved'));
    return;
  }
  if (e.target.name === 'kind' && e.target.closest('[data-form="busy"]')) {
    const form = e.target.closest('form');
    const once = e.target.value === 'once';
    form.querySelector('.weekly-only').hidden = once;
    form.querySelector('.once-only').hidden = !once;
  }
});

document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender && !isEditing() && !store.dragging) render(); }, 50));
document.addEventListener('pointerup', () => setTimeout(() => { if (pendingRender && !store.dragging && !isEditing()) render(); }, 60));

window.addEventListener('hashchange', () => {
  const v = location.hash.slice(1);
  if (VIEWS[v] && v !== store.view) { store.view = v; render(); }
});

// ------------------------------------------------------------------ boot

async function load() {
  try {
    apply(await api.state());
  } catch (err) {
    $('#view').innerHTML = `<div class="empty"><h2>${t('Cannot reach the planner')}</h2><p>${esc(err.message)}</p></div>`;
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
  window.cadence.version().then((v) => { store.version = v; });
  window.cadence.update?.get().then((u) => { store.update = u; if (store.data) render(); });
  window.cadence.update?.onChange((u) => { store.update = u; if (store.data) render(); });
}
load();
live(load);
setInterval(() => { if (store.data && !isEditing() && !store.dragging) { store.data.now = Date.now(); render(); } }, 60000);

// Focus timer: update the clock every second and finish the session at zero.
let finishing = false;
setInterval(() => {
  if (!store.data) return;
  const r = tickFocus(store, $('#focus'));
  if (r === 'done' && !finishing) {
    finishing = true;
    chime();
    if (document.hidden && 'Notification' in window && !window.cadence?.desktop) new Notification('Cadence', { body: t('Time is up. Take a break.') });
    finishFocus(true).finally(() => { finishing = false; });
  } else if (r === 'break-over') {
    store.breakUntil = null;
    chime();
    renderFocusNow();
  }
}, 1000);
