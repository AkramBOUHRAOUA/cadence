// Cadence core: state, planning, vault + timetable sync and the API routes.
// Used by the desktop app (electron/main.js) and by the optional web server (server.js).

import path from 'node:path';
import { loadState, saveState, DEFAULT_SETTINGS, PALETTE, newId } from './store.js';
import { scanVault, vaultSignature, setChecklistItem, expandHome } from './vault.js';
import { getTimetable, refreshTimetable, saveUpload, removeUpload, matchSubjects } from './timetable.js';
import { plan, describeUnits, computeStats, forecast, startOfDay, addDays } from './planner.js';
import { readTicks, writeNote } from './note.js';

const DAY = 86400000;

const state = loadState();
let vault = scanVault(state.settings);
let timetable = getTimetable();
let rev = 0;
let lastPlanDay = 0;
let refreshing = null;
let outlook = {};
state.ignoredEvents ??= [];
state.dismissedExamEvents ??= [];
state.focus ??= null;
const listeners = new Set();

// ---------------------------------------------------------------- helpers

function syncSubjects() {
  const keys = [...new Set(vault.units.map((u) => u.subject))].sort();
  keys.forEach((key, i) => {
    if (state.subjects[key]) return;
    const matiere = vault.units.find((u) => u.subject === key && u.matiere)?.matiere;
    state.subjects[key] = {
      name: matiere || key.charAt(0).toUpperCase() + key.slice(1),
      color: PALETTE[i % PALETTE.length],
      difficulty: 3,
      enabled: true,
      keywords: [key, ...(matiere ? [matiere] : [])],
    };
  });
}

// Timetable events, with `ignored` set on the ones the user said they are free during.
function classes() {
  const ignored = new Set(state.ignoredEvents);
  return matchSubjects(timetable.events, state.subjects).map((e) => ({ ...e, ignored: ignored.has(`${e.uid}|${e.start}`) }));
}

function ingestTicks() {
  let n = 0;
  try {
    const ids = new Set(readTicks(state.settings));
    for (const s of state.sessions) {
      if (ids.has(s.id) && (s.status === 'planned' || s.status === 'missed')) {
        s.status = 'done';
        n++;
      }
    }
  } catch (err) {
    console.warn(`[note] ${err.message}`);
  }
  return n;
}

function replan(reason) {
  const now = Date.now();
  ingestTicks();
  // old one-off busy blocks are noise
  state.busy = state.busy.filter((b) => b.kind !== 'once' || b.end > now - 30 * DAY);
  const result = plan({
    now,
    settings: state.settings,
    subjects: state.subjects,
    exams: state.exams,
    busy: state.busy,
    sessions: state.sessions,
    units: vault.units,
    classes: classes().filter((c) => !c.ignored),
  });
  state.sessions = result.sessions.filter((s) => s.end > now - 120 * DAY);
  if (state.focus && !state.sessions.some((s) => s.id === state.focus.sessionId && (s.status === 'planned' || s.status === 'missed'))) state.focus = null;
  lastPlanDay = startOfDay(now);
  try {
    outlook = forecast({
      now, settings: state.settings, subjects: state.subjects, exams: state.exams, busy: state.busy,
      sessions: state.sessions, units: vault.units, classes: classes().filter((c) => !c.ignored),
    });
  } catch (err) {
    console.warn(`[forecast] ${err.message}`);
    outlook = {};
  }
  saveState(state);
  try {
    writeNote(state.settings, { sessions: state.sessions, units: vault.units, subjects: state.subjects, exams: state.exams, now });
  } catch (err) {
    console.warn(`[note] cannot write the planning note: ${err.message}`);
  }
  rev++;
  for (const fn of listeners) { try { fn({ rev, reason }); } catch (err) { console.warn(err); } }
  if (reason) console.log(`[plan] ${reason}: ${state.sessions.filter((s) => s.status === 'planned' && s.start > now).length} upcoming sessions${result.missed ? `, ${result.missed} missed` : ''}`);
}

function rescanVault() {
  vault = scanVault(state.settings);
  syncSubjects();
}

async function refresh(force = false) {
  const urls = state.settings.calendarUrls.filter(Boolean);
  const due = !timetable.fetchedAt || Date.now() - timetable.fetchedAt > state.settings.refreshHours * 3600000;
  if (!urls.length || (!force && !due)) return;
  if (refreshing) return refreshing;
  refreshing = refreshTimetable(urls)
    .then((t) => { timetable = t; replan('timetable refreshed'); })
    .catch((err) => console.warn(`[timetable] ${err.message}`))
    .finally(() => { refreshing = null; });
  return refreshing;
}

// Timetable events that look like exams and are not in the exam list yet.
const EXAM_RE = /(^|[^a-zà-ÿ])(exam(en)?|partiel|épreuve|epreuve|rattrapage|contr[ôo]le (terminal|final|continu))([^a-zà-ÿ]|$)/i;
function examSuggestions(events, now) {
  const dismissed = new Set(state.dismissedExamEvents);
  return events
    .filter((e) => e.subject && !e.allDay && e.start > now && EXAM_RE.test(e.title) && !dismissed.has(`${e.uid}|${e.start}`))
    .filter((e) => !state.exams.some((x) => x.subject === e.subject && Math.abs(x.date - e.start) < 3 * 3600000))
    .map((e) => ({ id: `${e.uid}|${e.start}`, subject: e.subject, title: e.title, date: e.start }));
}

function payload() {
  const now = Date.now();
  const from = now - 70 * DAY;
  const to = now + 120 * DAY;
  const status = describeUnits(vault.units, state.sessions, now);
  return {
    now,
    rev,
    settings: state.settings,
    subjects: state.subjects,
    exams: state.exams,
    busy: state.busy,
    sessions: state.sessions,
    units: vault.units.map((u) => ({ ...u, status: status[u.id] })),
    vault: { ok: vault.ok, error: vault.error, root: vault.root, name: vault.root ? path.basename(vault.root) : '', count: vault.units.length },
    timetable: {
      fetchedAt: timetable.fetchedAt,
      sources: timetable.sources,
      uploaded: timetable.uploaded,
      events: classes().filter((e) => e.end > from && e.start < to),
    },
    examSuggestions: examSuggestions(classes(), now),
    forecast: outlook,
    focus: state.focus,
    stats: computeStats(state.sessions, now),
    refreshing: !!refreshing,
  };
}

function cleanSettings(input) {
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(k in input)) continue;
    const v = input[k];
    if (Array.isArray(def)) {
      if (Array.isArray(v)) out[k] = k === 'studyDays' ? v.map(Number).filter((d) => d >= 0 && d <= 6) : v.map((x) => String(x).trim()).filter(Boolean);
    } else if (typeof def === 'number') {
      const n = Number(v);
      if (Number.isFinite(n) && (n >= 0 || (k === 'lightDay' && n >= -1))) out[k] = n;
    } else if (typeof def === 'boolean') {
      out[k] = !!v;
    } else if (typeof v === 'string') {
      out[k] = v.trim();
    }
  }
  for (const k of ['dayStart', 'dayEnd', 'lunchStart', 'lunchEnd']) {
    if (k in out && out[k] && !/^\d{1,2}:\d{2}$/.test(out[k])) delete out[k];
  }
  for (const k of ['sessionMinutes', 'reviewMinutes']) if (k in out && out[k] < 10) out[k] = 10;
  const ENUMS = { theme: ['dracula', 'light', 'dark'], language: ['en', 'fr'], preferredTime: ['any', 'morning', 'afternoon', 'evening'] };
  for (const [k, allowed] of Object.entries(ENUMS)) if (k in out && !allowed.includes(out[k])) delete out[k];
  if ('lightDay' in out && out.lightDay > 6) delete out.lightDay;
  return out;
}

// ---------------------------------------------------------------- routes

const routes = [];
const route = (method, pattern, handler) => routes.push({ method, re: new RegExp(`^${pattern}$`), handler });

route('GET', '/api/state', () => payload());

route('POST', '/api/replan', () => { rescanVault(); replan('manual replan'); return payload(); });

route('POST', '/api/sessions/([a-z0-9]+)', (body, [id]) => {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) throw httpError(404, 'Session not found');
  const now = Date.now();
  if (body.status === 'done' || body.status === 'skipped') s.status = body.status;
  else if (body.status === 'planned') s.status = s.end <= now ? 'missed' : 'planned';
  if (typeof body.pinned === 'boolean') s.pinned = body.pinned;
  replan(`session ${body.status ?? (body.pinned ? 'pinned' : 'unpinned')}`);
  return payload();
});

// Drag and drop: move (and/or resize) a session. A moved session is pinned so
// the planner keeps it where it was put.
route('POST', '/api/sessions/([a-z0-9]+)/move', (body, [id]) => {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) throw httpError(404, 'Session not found');
  if (s.status !== 'planned') throw httpError(400, 'Only planned sessions can be moved');
  const start = Number(body.start);
  const end = Number(body.end ?? start + (s.end - s.start));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 10 * 60000 || end - start > 6 * 3600000) throw httpError(400, 'Invalid time');
  if (start < Date.now() - 5 * 60000) throw httpError(400, 'Pick a time in the future');
  s.start = start;
  s.end = end;
  s.pinned = true;
  replan('session moved');
  return payload();
});

// Focus timer. The timer itself runs in the window; the state lives here so it
// survives a restart and the tray can show it.
route('POST', '/api/focus', (body) => {
  const now = Date.now();
  const f = state.focus;
  if (body.action === 'start') {
    const s = state.sessions.find((x) => x.id === body.sessionId);
    if (!s) throw httpError(404, 'Session not found');
    if (s.status !== 'planned' && s.status !== 'missed') throw httpError(400, 'This session is already closed');
    state.focus = { sessionId: s.id, startedAt: now, runningSince: now, elapsed: 0, minutes: Math.round((s.end - s.start) / 60000) };
  } else if (!f) {
    throw httpError(400, 'No focus session running');
  } else if (body.action === 'pause' && f.runningSince) {
    f.elapsed += now - f.runningSince;
    f.runningSince = null;
  } else if (body.action === 'resume' && !f.runningSince) {
    f.runningSince = now;
  } else if (body.action === 'finish' || body.action === 'cancel') {
    const spent = f.elapsed + (f.runningSince ? now - f.runningSince : 0);
    const s = state.sessions.find((x) => x.id === f.sessionId);
    state.focus = null;
    if (s && body.action === 'finish') {
      s.status = 'done';
      s.actualMinutes = Math.max(1, Math.round(spent / 60000));
    }
    replan(body.action === 'finish' ? 'focus finished' : 'focus cancelled');
    return payload();
  }
  saveState(state);
  rev++;
  for (const fn of listeners) { try { fn({ rev, reason: 'focus' }); } catch (err) { console.warn(err); } }
  return payload();
});

route('POST', '/api/pause', (body) => {
  const now = Date.now();
  const until = Number(body.until) || addDays(startOfDay(now), 1);
  state.busy.push({ id: newId(), kind: 'once', title: body.title || 'Unavailable', start: now, end: until });
  for (const s of state.sessions) if (s.status === 'planned' && s.start < now && s.end > now) s.status = 'skipped';
  replan('paused');
  return payload();
});

route('PUT', '/api/settings', (body) => {
  const before = JSON.stringify([state.settings.vaultPath, state.settings.unitsFolder, state.settings.checklistHeading]);
  const beforeUrls = JSON.stringify(state.settings.calendarUrls);
  Object.assign(state.settings, cleanSettings(body));
  if (JSON.stringify([state.settings.vaultPath, state.settings.unitsFolder, state.settings.checklistHeading]) !== before) rescanVault();
  replan('settings changed');
  if (JSON.stringify(state.settings.calendarUrls) !== beforeUrls) refresh(true);
  return payload();
});

route('PUT', '/api/subjects/([^/]+)', (body, [key]) => {
  const s = state.subjects[decodeURIComponent(key)];
  if (!s) throw httpError(404, 'Unknown subject');
  if (typeof body.name === 'string' && body.name.trim()) s.name = body.name.trim();
  if (typeof body.color === 'string' && /^#[0-9a-f]{6}$/i.test(body.color)) s.color = body.color;
  if (body.difficulty !== undefined) s.difficulty = Math.min(5, Math.max(1, Number(body.difficulty) || 3));
  if (typeof body.enabled === 'boolean') s.enabled = body.enabled;
  if (Array.isArray(body.keywords)) s.keywords = body.keywords.map((k) => String(k).trim()).filter(Boolean);
  replan('subject changed');
  return payload();
});

route('POST', '/api/exams', (body) => {
  const date = Number(body.date);
  if (!state.subjects[body.subject] || !Number.isFinite(date)) throw httpError(400, 'Pick a subject and a date');
  state.exams.push({ id: newId(), subject: body.subject, title: String(body.title || 'Exam').trim() || 'Exam', date });
  replan('exam added');
  return payload();
});

route('DELETE', '/api/exams/([a-z0-9]+)', (body, [id]) => {
  state.exams = state.exams.filter((e) => e.id !== id);
  replan('exam removed');
  return payload();
});

route('POST', '/api/busy', (body) => {
  const title = String(body.title || 'Busy').trim() || 'Busy';
  if (body.kind === 'weekly') {
    if (!/^\d{1,2}:\d{2}$/.test(body.start) || !/^\d{1,2}:\d{2}$/.test(body.end)) throw httpError(400, 'Invalid time');
    state.busy.push({ id: newId(), kind: 'weekly', title, weekday: Number(body.weekday), start: body.start, end: body.end });
  } else {
    const start = Number(body.start);
    const end = Number(body.end);
    if (!(end > start)) throw httpError(400, 'The end must be after the start');
    state.busy.push({ id: newId(), kind: 'once', title, start, end });
  }
  replan('busy block added');
  return payload();
});

route('DELETE', '/api/busy/([a-z0-9]+)', (body, [id]) => {
  state.busy = state.busy.filter((b) => b.id !== id);
  replan('busy block removed');
  return payload();
});

route('POST', '/api/units/check', (body) => {
  setChecklistItem(state.settings, String(body.unitId), Number(body.line), String(body.text), !!body.checked);
  rescanVault();
  replan('checklist updated');
  return payload();
});

route('POST', '/api/events/ignore', (body) => {
  const id = String(body.id || '');
  if (!timetable.events.some((e) => `${e.uid}|${e.start}` === id)) throw httpError(404, 'Event not found');
  const set = new Set(state.ignoredEvents);
  if (body.ignored) set.add(id); else set.delete(id);
  // forget ignored events that are long gone
  const known = new Set(timetable.events.map((e) => `${e.uid}|${e.start}`));
  state.ignoredEvents = [...set].filter((x) => known.has(x));
  replan(body.ignored ? 'event ignored' : 'event counted again');
  return payload();
});

route('POST', '/api/exams/suggestions', (body) => {
  const sug = examSuggestions(classes(), Date.now()).find((x) => x.id === body.id);
  if (!sug) throw httpError(404, 'Suggestion not found');
  if (body.accept) {
    const name = state.subjects[sug.subject]?.name || sug.subject;
    state.exams.push({ id: newId(), subject: sug.subject, title: `${name} exam`, date: sug.date });
    replan('exam added from the timetable');
  } else {
    state.dismissedExamEvents.push(sug.id);
    saveState(state);
    rev++;
    for (const fn of listeners) { try { fn({ rev, reason: 'suggestion dismissed' }); } catch (err) { console.warn(err); } }
  }
  return payload();
});

route('POST', '/api/vault/rescan', () => { rescanVault(); replan('vault rescanned'); return payload(); });

route('POST', '/api/timetable/refresh', async () => { await refresh(true); return payload(); });

route('POST', '/api/timetable/upload', (body) => {
  saveUpload(String(body.text || ''));
  timetable = getTimetable();
  replan('timetable uploaded');
  return payload();
});

route('DELETE', '/api/timetable/upload', () => {
  removeUpload();
  timetable = getTimetable();
  replan('uploaded timetable removed');
  return payload();
});

route('GET', '/api/vault/check', (body, m, url) => {
  const p = expandHome(url.searchParams.get('path') || '');
  const probe = scanVault({ ...state.settings, vaultPath: p, unitsFolder: url.searchParams.get('folder') || state.settings.unitsFolder });
  return { ok: probe.ok, error: probe.error, count: probe.units.length, subjects: [...new Set(probe.units.map((u) => u.subject))] };
});

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

// ---------------------------------------------------------------- background loop

function tick() {
  const now = Date.now();
  try {
    if (vaultSignature(state.settings) !== vault.signature) {
      rescanVault();
      return replan('vault changed');
    }
    const ticks = readTicks(state.settings);
    if (ticks.some((id) => state.sessions.some((s) => s.id === id && s.status !== 'done'))) return replan('ticked in Obsidian');
    if (state.sessions.some((s) => s.status === 'planned' && s.end <= now)) return replan('session missed');
    if (startOfDay(now) !== lastPlanDay) return replan('new day');
  } catch (err) {
    console.warn(`[tick] ${err.message}`);
  }
  refresh();
}

let started = false;

/** Load, plan once, then keep everything in sync every 30 s. */
export function start() {
  if (started) return;
  started = true;
  syncSubjects();
  replan('startup');
  refresh();
  setInterval(tick, 30000);
}

/** Call fn({ rev, reason }) whenever the plan changes. Returns an unsubscribe function. */
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getState() {
  return state;
}

export function getRev() {
  return rev;
}

/**
 * Run one API call. url is a URL object (only pathname and searchParams are used).
 * @returns {Promise<{status:number, data:any}>}
 */
export async function handle(method, url, body = {}) {
  const r = routes.find((x) => x.method === method && x.re.test(url.pathname));
  if (!r) return { status: 404, data: { error: 'Not found' } };
  try {
    const params = r.re.exec(url.pathname).slice(1);
    return { status: 200, data: await r.handler(body || {}, params, url) };
  } catch (err) {
    if (!err.status) console.error(err);
    return { status: err.status || 500, data: { error: err.message } };
  }
}

export { payload, replan };
export { httpError };
