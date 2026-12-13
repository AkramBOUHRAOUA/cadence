import { esc, md, icon, hhmm, fmt, rgba, relDays, obsidianUrl, KIND_LABEL, STATE_LABEL, startOfDay, DAY } from './util.js';
import { subjectColor, subjectName } from './views/week.js';

const STATUS = { planned: 'Planned', done: 'Done', missed: 'Missed', skipped: 'Skipped' };

export function renderDrawer(store) {
  const d = store.data;
  const { type, id } = store.drawer;
  if (type === 'session') {
    const s = d.sessions.find((x) => x.id === id);
    return s ? sessionDrawer(d, s) : '';
  }
  if (type === 'unit') {
    const u = d.units.find((x) => x.id === id);
    return u ? shell(d, u.subject, `<h2>${esc(u.title)}</h2>${unitBody(d, u)}`) : '';
  }
  if (type === 'class') {
    const c = d.timetable.events.find((x) => `${x.uid}|${x.start}` === id);
    return c ? classDrawer(d, c) : '';
  }
  return '';
}

function shell(d, subject, body, kicker = '') {
  const c = subjectColor(d, subject);
  return `<div class="drawer-inner" style="--c:${c};--bg:${rgba(c, 0.14)}">
    <div class="drawer-head">
      <span class="chip" style="--c:${c}">${esc(subjectName(d, subject) || 'Class')}</span>
      ${kicker}
      <button class="icon-btn" data-action="close-drawer" title="Close (Esc)">${icon('x', 18)}</button>
    </div>
    <div class="drawer-body">${body}</div>
  </div>`;
}

function sessionDrawer(d, s) {
  const now = Date.now();
  const unit = s.unitId ? d.units.find((u) => u.id === s.unitId) : null;
  const exam = s.examId ? d.exams.find((e) => e.id === s.examId) : null;
  const part = s.kind === 'learn' && s.parts > 1 ? ` · part ${s.part} of ${s.parts}` : '';
  const actions = [];
  if (s.status === 'planned' || s.status === 'missed') {
    actions.push(`<button class="btn success" data-action="session-done" data-id="${s.id}">${icon('check', 16)} Mark done</button>`);
    if (s.status === 'planned') actions.push(`<button class="btn ghost" data-action="session-skip" data-id="${s.id}">${icon('x', 16)} Skip</button>`);
  } else {
    actions.push(`<button class="btn ghost" data-action="session-undo" data-id="${s.id}">${icon('undo', 16)} Undo</button>`);
  }
  if (s.status === 'planned' && s.end > now) {
    actions.push(`<button class="btn ghost ${s.pinned ? 'active' : ''}" data-action="session-pin" data-id="${s.id}" data-pinned="${!!s.pinned}" title="A pinned session stays in place when the plan changes">${icon('pin', 16)} ${s.pinned ? 'Pinned' : 'Pin'}</button>`);
  }
  if (unit && d.vault.ok) actions.push(`<a class="btn ghost" href="${obsidianUrl(d.vault.name, unit.file)}">${icon('external', 16)} Open in Obsidian</a>`);

  const why = whyText(d, s, unit, exam, now);
  let body = `
    <div class="kind-line"><span class="kind-badge ${s.kind}">${KIND_LABEL[s.kind]}</span><span class="status-badge ${s.status}">${STATUS[s.status]}</span></div>
    <h2>${esc(s.title)}</h2>
    <div class="when">${icon('clock', 14)} ${fmt.full.format(s.start)} · ${hhmm(s.start)} – ${hhmm(s.end)}${part}</div>
    <div class="actions-row">${actions.join('')}</div>
    ${why ? `<div class="why">${icon('sparkles', 14)}<span>${why}</span></div>` : ''}`;
  if (unit) body += unitBody(d, unit);
  if (exam) body += examBody(d, exam, now);
  return shell(d, s.subject, body);
}

function whyText(d, s, unit, exam, now) {
  const bits = [];
  if (s.status === 'missed') bits.push('This slot passed without being ticked, so the chapter got a priority boost and was moved to a later slot.');
  if (s.kind === 'review' && unit) bits.push(`Spaced review #${s.stage ?? (unit.status.reviewDone + 1)}: going back over a chapter at growing intervals (1, 3, 7, 14, 30 days) fixes it in long-term memory.`);
  if (s.kind === 'learn' && unit) {
    const left = unit.total - unit.checked;
    bits.push(unit.total ? `${unit.checked}/${unit.total} checklist items ticked. Tick them below as you go: once all are ticked, the chapter switches to reviews.` : 'Work through the note and its exercises.');
    if (left === 0) bits.push('Everything is ticked: this is a consolidation pass.');
  }
  if (exam) bits.push(`Exam ${relDays(exam.date, now)}: practise past papers and the weakest chapters below.`);
  const next = d.exams.filter((e) => e.subject === s.subject && e.date > now).sort((a, b) => a.date - b.date)[0];
  if (next && !exam) bits.push(`Next ${esc(subjectName(d, s.subject))} exam ${relDays(next.date, now)}.`);
  return bits.join(' ');
}

function unitBody(d, u) {
  const st = u.status;
  const now = Date.now();
  const pct = u.total ? Math.round((u.checked / u.total) * 100) : null;
  const checklist = u.checklist.length ? `
    <div class="section-title"><span>What I can do</span><span class="muted small">${u.checked}/${u.total} · synced with the note</span></div>
    <div class="checklist">${u.checklist.map((c) => `
      <button class="check ${c.checked ? 'on' : ''}" data-action="check-item" data-unit="${esc(u.id)}" data-line="${c.line}" data-text="${esc(c.text)}" data-checked="${c.checked}">
        <span class="box">${c.checked ? icon('check', 13) : ''}</span><span class="txt">${md(c.text)}</span>
      </button>`).join('')}</div>` : '<p class="muted small">This note has no checklist section, so progress comes from finished sessions only.</p>';

  const history = d.sessions.filter((s) => s.unitId === u.id).sort((a, b) => a.start - b.start);
  const historyHTML = history.length ? `
    <div class="section-title"><span>Sessions</span><span class="muted small">${history.filter((h) => h.status === 'done').length} done</span></div>
    <div class="history">${history.map((h) => `
      <button class="hist ${h.status}" data-action="open-session" data-id="${h.id}">
        <span class="hist-dot"></span><span>${KIND_LABEL[h.kind]}</span><span class="muted">${fmt.dateTime.format(h.start)}</span><span class="hist-status">${STATUS[h.status]}</span>
      </button>`).join('')}</div>` : '';

  return `
    <div class="unit-stats">
      <div><b>${pct === null ? '—' : `${pct}%`}</b><small>checklist</small></div>
      <div><b>${st.learnDone}/${u.learnTotal}</b><small>learn sessions</small></div>
      <div><b>${st.reviewDone}</b><small>reviews</small></div>
      <div><b>${u.flashcards}</b><small>flashcards</small></div>
    </div>
    <div class="state-line"><span class="state-chip ${st.state}">${STATE_LABEL[st.state]}</span>
      ${st.nextSession ? `<span class="muted small">Next: ${KIND_LABEL[st.nextSession.kind].toLowerCase()} ${relDays(st.nextSession.start, now)} at ${hhmm(st.nextSession.start)}</span>` : ''}
      ${st.missed ? `<span class="missed-tag">${st.missed} missed</span>` : ''}
    </div>
    ${u.chapter ? `<p class="muted small">${esc(u.chapter)}</p>` : ''}
    ${checklist}
    ${historyHTML}`;
}

function examBody(d, exam, now) {
  const units = d.units.filter((u) => u.subject === exam.subject).sort((a, b) => (a.mastery ?? 0) - (b.mastery ?? 0)).slice(0, 6);
  return `
    <div class="section-title"><span>Weakest chapters</span><span class="muted small">exam ${fmt.dayMonth.format(exam.date)}</span></div>
    <div class="weak-list">${units.map((u) => `
      <button class="weak" data-action="open-unit" data-id="${esc(u.id)}">
        <span>${esc(u.title)}</span>
        <span class="bar"><span style="width:${Math.round((u.mastery ?? 0) * 100)}%"></span></span>
      </button>`).join('')}</div>`;
}

function classDrawer(d, c) {
  const days = Math.round((startOfDay(c.start) - startOfDay(Date.now())) / DAY);
  const body = `
    <div class="kind-line"><span class="kind-badge class">Class</span>${c.ignored ? '<span class="status-badge done">You are free</span>' : ''}</div>
    <h2>${esc(c.title)}</h2>
    <div class="when">${icon('clock', 14)} ${fmt.full.format(c.start)} · ${hhmm(c.start)} – ${hhmm(c.end)} <span class="muted">(${relDays(c.start, Date.now())})</span></div>
    ${c.location ? `<div class="when">${icon('mapPin', 14)} ${esc(c.location)}</div>` : ''}
    <div class="actions-row">
      <button class="btn ${c.ignored ? 'ghost' : 'success'}" data-action="ignore-event" data-id="${esc(`${c.uid}|${c.start}`)}" data-ignored="${!!c.ignored}">
        ${icon(c.ignored ? 'undo' : 'check', 16)} ${c.ignored ? 'Count it as busy again' : 'I’m free during this'}</button>
    </div>
    ${c.ignored ? '<p class="muted small">Cadence ignores this event and may plan study during it.</p>' : ''}
    ${c.description ? `<pre class="desc">${esc(c.description)}</pre>` : ''}
    ${c.subject
      ? `<p class="muted small">Matched to <b>${esc(subjectName(d, c.subject))}</b>: after this class, that subject gets a small boost for 2 days${days < 0 ? '' : ' to review while it is fresh'}.</p>`
      : '<p class="muted small">Not matched to any subject. Add a keyword from this title to a subject in <b>Courses</b> to colour it and to plan a review after it.</p>'}`;
  return shell(d, c.subject, body);
}
