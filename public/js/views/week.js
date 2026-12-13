import { esc, icon, hhmm, fmt, duration, countdown, rgba, startOfDay, addDays, startOfWeek, MIN, DAY, KIND_LABEL, obsidianUrl, shortTitle } from '../util.js';

const HOUR_PX = 58;
const NEUTRAL = '#6272a4';

function toMinutes(hhmmStr) {
  const [h, m] = String(hhmmStr || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function subjectColor(d, key) {
  return (key && d.subjects[key]?.color) || NEUTRAL;
}

export function subjectName(d, key) {
  return (key && d.subjects[key]?.name) || key || '';
}

export function subjectShort(d, key) {
  if (!key) return '';
  if (d.subjects[key]?.short) return d.subjects[key].short;
  return key.length <= 3 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);
}

export function sessionLabel(s) {
  return s.kind === 'exam' ? s.title.replace(/^Exam prep · /, '') : shortTitle(s.title);
}

function weekEvents(d, ws, we) {
  const out = [];
  for (const c of d.timetable.events) {
    if (c.end <= ws || c.start >= we) continue;
    out.push({ type: c.allDay ? 'allday' : 'class', id: `${c.uid}|${c.start}`, start: c.start, end: c.end, title: c.title, location: c.location, subject: c.subject, ignored: c.ignored });
  }
  for (const s of d.sessions) {
    if (s.end <= ws || s.start >= we || s.status === 'skipped') continue;
    out.push({ type: 'session', id: s.id, start: s.start, end: s.end, s });
  }
  for (const b of d.busy) {
    if (b.kind === 'once') {
      if (b.end > ws && b.start < we) out.push({ type: 'busy', id: b.id, start: b.start, end: b.end, title: b.title });
    } else {
      for (let day = ws; day < we; day = addDays(day, 1)) {
        if (new Date(day).getDay() !== Number(b.weekday)) continue;
        out.push({ type: 'busy', id: `${b.id}|${day}`, start: day + toMinutes(b.start) * MIN, end: day + toMinutes(b.end) * MIN, title: b.title });
      }
    }
  }
  return out;
}

// Side-by-side layout for overlapping events of one day.
function layout(events) {
  const sorted = [...events].sort((a, b) => a.start - b.start || b.end - a.end);
  let cluster = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const lanes = [];
    for (const ev of cluster) {
      let lane = lanes.findIndex((end) => end <= ev.start);
      if (lane < 0) { lane = lanes.length; lanes.push(0); }
      lanes[lane] = ev.end;
      ev.lane = lane;
    }
    for (const ev of cluster) ev.lanes = lanes.length;
    cluster = [];
  };
  for (const ev of sorted) {
    if (ev.start >= clusterEnd && cluster.length) { flush(); clusterEnd = -Infinity; }
    cluster.push(ev);
    clusterEnd = Math.max(clusterEnd, ev.end);
  }
  if (cluster.length) flush();
  return sorted;
}

function eventHTML(d, ev, dayStartMs, startMin) {
  const top = ((ev.start - dayStartMs) / MIN - startMin) * (HOUR_PX / 60);
  const height = Math.max(20, ((ev.end - ev.start) / MIN) * (HOUR_PX / 60) - 3);
  const w = 100 / ev.lanes;
  const pos = `top:${top}px;height:${height}px;left:calc(${ev.lane * w}% + 3px);width:calc(${w}% - 6px)`;
  const compact = height < 30 ? ' compact' : height < 62 ? ' short' : '';
  const time = `${hhmm(ev.start)} – ${hhmm(ev.end)}`;
  if (ev.type === 'class') {
    const c = subjectColor(d, ev.subject);
    return `<button class="ev class${compact}${ev.ignored ? ' ignored' : ''}" style="${pos};--c:${c}" data-action="open-class" data-id="${esc(ev.id)}" title="${esc(`${ev.title}\n${time}${ev.location ? `\n${ev.location}` : ''}`)}">
      <span class="ev-title">${esc(ev.title)}</span>
      <span class="ev-meta">${time}${ev.location ? ` · ${esc(ev.location)}` : ''}</span>
    </button>`;
  }
  if (ev.type === 'busy') {
    return `<div class="ev busy${compact}" style="${pos}" title="${esc(ev.title)}"><span class="ev-title">${esc(ev.title)}</span><span class="ev-meta">${time}</span></div>`;
  }
  const s = ev.s;
  const c = subjectColor(d, s.subject);
  const part = s.kind === 'learn' && s.parts > 1 ? ` · ${s.part}/${s.parts}` : '';
  const badge = s.status === 'done' ? icon('check', 13) : s.status === 'missed' ? icon('repeat', 13) : s.pinned ? icon('pin', 12) : '';
  return `<button class="ev session ${s.kind} ${s.status}${compact}" style="${pos};--c:${c};--bg:${rgba(c, 0.16)};--bg2:${rgba(c, 0.07)}" data-action="open-session" data-id="${s.id}"
      title="${esc(`${subjectName(d, s.subject)} — ${s.title}\n${KIND_LABEL[s.kind]} · ${time}`)}">
    <span class="ev-top"><span class="ev-kind">${KIND_LABEL[s.kind]} · ${esc(subjectShort(d, s.subject))}${part}</span>${badge ? `<span class="ev-badge">${badge}</span>` : ''}</span>
    <span class="ev-title">${height < 30 ? `<em>${s.kind === 'review' ? 'Review' : KIND_LABEL[s.kind]}</em> ` : ''}${esc(sessionLabel(s))}</span>
    <span class="ev-meta">${time}</span>
  </button>`;
}

export function renderWeek(store) {
  const d = store.data;
  const now = Date.now();
  const ws = addDays(startOfWeek(now), store.weekOffset * 7);
  const we = addDays(ws, 7);
  const events = weekEvents(d, ws, we);

  let startMin = Math.floor(toMinutes(d.settings.dayStart) / 60) * 60;
  let endMin = Math.ceil(toMinutes(d.settings.dayEnd) / 60) * 60;
  for (const ev of events) {
    if (ev.type === 'allday') continue;
    const dayStart = startOfDay(ev.start);
    const s = (ev.start - dayStart) / MIN;
    const e = Math.min(1440, s + (ev.end - ev.start) / MIN);
    startMin = Math.min(startMin, Math.floor(s / 60) * 60);
    endMin = Math.max(endMin, Math.ceil(e / 60) * 60);
  }
  const height = ((endMin - startMin) / 60) * HOUR_PX;
  const winStart = toMinutes(d.settings.dayStart) - startMin;
  const winEnd = toMinutes(d.settings.dayEnd) - startMin;
  const lunchS = toMinutes(d.settings.lunchStart) - startMin;
  const lunchE = toMinutes(d.settings.lunchEnd) - startMin;
  const px = (m) => m * (HOUR_PX / 60);

  const days = [];
  for (let i = 0; i < 7; i++) days.push(addDays(ws, i));
  const today = startOfDay(now);
  const studyDays = d.settings.studyDays || [];

  const head = days.map((day) => {
    const isToday = day === today;
    const dayEnd = addDays(day, 1);
    const minutes = d.sessions.filter((s) => s.start >= day && s.start < dayEnd && s.status !== 'skipped' && s.status !== 'missed').reduce((a, s) => a + (s.end - s.start) / MIN, 0);
    return `<div class="day-head ${isToday ? 'today' : ''} ${day < today ? 'past' : ''}">
      <span class="dh-name">${fmt.weekday.format(day)}</span>
      <span class="dh-num">${new Date(day).getDate()}</span>
      ${minutes ? `<span class="dh-load" title="Study time planned">${duration(minutes)}</span>` : ''}
    </div>`;
  }).join('');

  const allday = events.filter((e) => e.type === 'allday');
  const alldayRow = allday.length ? `<div class="allday-row"><div class="gutter">all day</div>${days.map((day) => {
    const list = allday.filter((e) => e.start < addDays(day, 1) && e.end > day);
    return `<div class="allday-cell">${list.map((e) => `<span class="allday-chip" title="${esc(e.title)}">${esc(e.title)}</span>`).join('')}</div>`;
  }).join('')}</div>` : '';

  const hours = [];
  for (let m = startMin; m < endMin; m += 60) hours.push(`<div class="hour" style="height:${HOUR_PX}px"><span>${String(m / 60).padStart(2, '0')}:00</span></div>`);

  const cols = days.map((day) => {
    const dayEnd = addDays(day, 1);
    const list = layout(events.filter((e) => e.type !== 'allday' && e.start < dayEnd && e.end > day)
      .map((e) => ({ ...e, start: Math.max(e.start, day), end: Math.min(e.end, dayEnd) })));
    const isToday = day === today;
    const nowMin = (now - day) / MIN;
    const nowLine = isToday && nowMin >= startMin && nowMin <= endMin ? `<div class="now-line" style="top:${px((now - day) / MIN - startMin)}px"><span></span></div>` : '';
    const off = !studyDays.includes(new Date(day).getDay());
    return `<div class="col ${isToday ? 'today' : ''} ${day < today ? 'past' : ''} ${off ? 'off' : ''}">
      ${winStart > 0 ? `<div class="shade" style="top:0;height:${px(winStart)}px"></div>` : ''}
      ${winEnd < endMin - startMin ? `<div class="shade" style="top:${px(winEnd)}px;bottom:0"></div>` : ''}
      ${lunchE > lunchS ? `<div class="lunch" style="top:${px(lunchS)}px;height:${px(lunchE - lunchS)}px"><span>lunch</span></div>` : ''}
      ${list.map((ev) => eventHTML(d, ev, day, startMin)).join('')}
      ${nowLine}
    </div>`;
  }).join('');

  const onboarding = (!d.vault.ok || (!d.timetable.events.length && !d.settings.calendarUrls.length)) ? onboardingCard(d) : '';

  return `
  <div class="week">
    <div class="cal card">
      ${onboarding}
      <div class="cal-head"><div class="gutter"></div>${head}</div>
      ${alldayRow}
      <div class="cal-body">
        <div class="cal-grid" style="height:${height}px">
          <div class="hours">${hours.join('')}</div>
          <div class="cols" style="--hour:${HOUR_PX}px">${cols}</div>
        </div>
      </div>
      <div class="legend">
        <span><i class="lg class"></i>Class</span>
        <span><i class="lg learn"></i>Learn</span>
        <span><i class="lg review"></i>Review</span>
        <span><i class="lg exam"></i>Exam prep</span>
        <span><i class="lg busy"></i>Busy</span>
        <span class="legend-hint">Sessions not ticked by the end of their slot are moved automatically</span>
      </div>
    </div>
    ${todayPanel(d, now)}
  </div>`;
}

function onboardingCard(d) {
  const steps = [
    { done: d.vault.ok, title: 'Connect your Obsidian vault', text: 'Cadence reads your chapter notes and their checklists to know what to study.' },
    { done: d.timetable.events.length > 0, title: 'Add your timetable', text: 'Paste your ADE iCal export link (or any .ics link) so study time never clashes with class.' },
    { done: d.exams.length > 0, title: 'Add your exam dates', text: 'The closer an exam, the more its subject gets planned.', view: 'exams' },
  ];
  return `<div class="onboarding">
    <div class="ob-title">${icon('sparkles', 18)} Let's set up your planner</div>
    <div class="ob-steps">${steps.map((s, i) => `
      <button class="ob-step ${s.done ? 'done' : ''}" data-action="goto" data-view="${s.view || 'settings'}">
        <span class="ob-num">${s.done ? icon('check', 14) : i + 1}</span>
        <span><b>${s.title}</b><small>${s.text}</small></span>
      </button>`).join('')}</div>
  </div>`;
}

function todayPanel(d, now) {
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const sessions = d.sessions.filter((s) => s.status !== 'skipped');
  const current = sessions.find((s) => s.status === 'planned' && s.start <= now && s.end > now);
  const next = sessions.find((s) => s.status === 'planned' && s.start > now);
  const focus = current || next;
  const unit = focus?.unitId ? d.units.find((u) => u.id === focus.unitId) : null;

  let hero;
  if (focus) {
    const c = subjectColor(d, focus.subject);
    const progress = current ? (now - current.start) / (current.end - current.start) : 0;
    hero = `<div class="hero" style="--c:${c};--bg:${rgba(c, 0.18)}">
      <div class="hero-top">
        <span class="hero-label">${current ? `${icon('clock', 13)} Now` : `Up next · ${countdown(focus.start, now)}`}</span>
        <span class="chip" style="--c:${c}">${esc(subjectName(d, focus.subject))}</span>
      </div>
      <button class="hero-title" data-action="open-session" data-id="${focus.id}">${esc(sessionLabel(focus))}</button>
      <div class="hero-meta">${KIND_LABEL[focus.kind]}${focus.kind === 'learn' && focus.parts > 1 ? ` · part ${focus.part}/${focus.parts}` : ''} · ${hhmm(focus.start)} – ${hhmm(focus.end)}${focus.start >= tomorrow ? ` · ${fmt.weekday.format(focus.start)}` : ''}</div>
      ${current ? `<div class="hero-bar"><span style="width:${(progress * 100).toFixed(1)}%"></span></div>` : ''}
      <div class="hero-actions">
        <button class="btn sm success" data-action="session-done" data-id="${focus.id}">${icon('check', 14)} Done</button>
        <button class="btn sm ghost" data-action="session-skip" data-id="${focus.id}">${icon('x', 14)} Skip</button>
        ${unit && d.vault.ok ? `<a class="btn sm ghost" href="${obsidianUrl(d.vault.name, unit.file)}">${icon('external', 14)} Open note</a>` : ''}
      </div>
    </div>`;
  } else {
    hero = `<div class="hero empty-hero"><div class="hero-label">Nothing planned</div><div class="hero-meta">${d.units.length ? 'All caught up. Enjoy the free time.' : 'Connect your vault to get a plan.'}</div></div>`;
  }

  const items = [
    ...d.timetable.events.filter((c) => !c.allDay && !c.ignored && c.start < tomorrow && c.end > today).map((c) => ({ type: 'class', start: c.start, end: c.end, c })),
    ...sessions.filter((s) => s.start < tomorrow && s.end > today).map((s) => ({ type: 'session', start: s.start, end: s.end, s })),
  ].sort((a, b) => a.start - b.start);

  const list = items.length ? items.map((it) => {
    const past = it.end <= now;
    if (it.type === 'class') {
      const c = subjectColor(d, it.c.subject);
      return `<button class="agenda-item class ${past ? 'past' : ''}" data-action="open-class" data-id="${esc(`${it.c.uid}|${it.c.start}`)}" style="--c:${c}">
        <span class="ag-time">${hhmm(it.start)}<small>${hhmm(it.end)}</small></span>
        <span class="ag-bar"></span>
        <span class="ag-body"><b>${esc(it.c.title)}</b><small>${icon('mapPin', 11)} ${esc(it.c.location || 'Class')}</small></span>
      </button>`;
    }
    const s = it.s;
    const c = subjectColor(d, s.subject);
    const act = s.status === 'done'
      ? `<span class="ag-act done" data-action="session-undo" data-id="${s.id}" title="Undo">${icon('check', 14)}</span>`
      : `<span class="ag-act" data-action="session-done" data-id="${s.id}" title="Mark done">${icon('check', 14)}</span>`;
    return `<div class="agenda-item session ${s.status} ${past ? 'past' : ''}" style="--c:${c}">
      <span class="ag-time">${hhmm(it.start)}<small>${hhmm(it.end)}</small></span>
      <span class="ag-bar"></span>
      <button class="ag-body" data-action="open-session" data-id="${s.id}"><b>${esc(sessionLabel(s))}</b><small>${KIND_LABEL[s.kind]} · ${esc(subjectShort(d, s.subject))}${s.status === 'missed' ? ' · <em>missed, moved</em>' : ''}</small></button>
      ${act}
    </div>`;
  }).join('') : '<div class="muted small pad">Nothing today.</div>';

  const exams = d.exams.filter((e) => e.date > now).sort((a, b) => a.date - b.date).slice(0, 4);
  const examList = exams.length ? exams.map((e) => {
    const days = Math.max(0, Math.round((startOfDay(e.date) - today) / DAY));
    const subUnits = d.units.filter((u) => u.subject === e.subject);
    const mastery = subUnits.length ? subUnits.reduce((a, u) => a + (u.mastery ?? 0), 0) / subUnits.length : 0;
    const c = subjectColor(d, e.subject);
    return `<div class="exam-mini" style="--c:${c}">
      <div class="em-days ${days <= 3 ? 'hot' : ''}"><b>${days}</b><small>${days === 1 ? 'day' : 'days'}</small></div>
      <div class="em-body"><b>${esc(subjectName(d, e.subject))}</b><small>${esc(e.title)} · ${fmt.dayMonth.format(e.date)}</small>
        <div class="bar"><span style="width:${Math.round(mastery * 100)}%;background:${c}"></span></div></div>
    </div>`;
  }).join('') : `<button class="muted small pad link" data-action="goto" data-view="exams">${icon('plus', 13)} Add your exam dates</button>`;

  const todayStudy = sessions.filter((s) => s.start >= today && s.start < tomorrow && s.status !== 'missed');
  const doneMin = todayStudy.filter((s) => s.status === 'done').reduce((a, s) => a + (s.end - s.start) / MIN, 0);
  const totalMin = todayStudy.reduce((a, s) => a + (s.end - s.start) / MIN, 0);

  return `<aside class="today-panel">
    ${hero}
    <div class="card panel">
      <div class="panel-head"><h3>Today</h3><span class="muted small">${duration(doneMin)} / ${duration(totalMin)} studied</span></div>
      <div class="agenda">${list}</div>
    </div>
    <div class="card panel">
      <div class="panel-head"><h3>Exams</h3><button class="link small" data-action="goto" data-view="exams">Manage</button></div>
      <div class="exam-list">${examList}</div>
    </div>
  </aside>`;
}

export function afterWeek(root, store) {
  const body = root.querySelector('.cal-body');
  if (!body) return;
  if (store.calScroll !== null && store.calScroll !== undefined) {
    body.scrollTop = store.calScroll;
  } else {
    const line = body.querySelector('.now-line');
    const target = line ? line.offsetTop - body.clientHeight / 3 : 0;
    body.scrollTop = Math.max(0, target);
    store.calScroll = body.scrollTop;
  }
}
