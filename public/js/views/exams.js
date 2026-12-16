import { esc, icon, fmt, hhmm, startOfDay, addDays, ymd, DAY, MIN, duration } from '../util.js';
import { t, tn } from '../i18n.js';
import { subjectName, trackLabel } from './week.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayName = (w) => fmt.weekdayLong.format(new Date(2024, 0, 7 + w)); // 7 Jan 2024 was a Sunday

function outlook(d, e) {
  const f = d.forecast?.[e.id];
  if (!f) return '';
  let text;
  if (f.status === 'ok') {
    text = f.required
      ? t('All {n} learn sessions fit before the exam. Everything learnt by {date}.', { n: f.required, date: fmt.dayMonth.format(f.readyBy) })
      : t('Every chapter is already learnt. The plan keeps reviews going until the exam.');
  } else if (f.missing === 0) {
    text = t('It fits, but the last chapter is only learnt the day before. Not much room if you miss a session.');
  } else {
    text = tn(f.missing, '{n} learn session out of {total} does not fit before the exam.', '{n} learn sessions out of {total} do not fit before the exam.', { total: f.required });
  }
  let fix = '';
  if (f.missing > 0 && f.extraMinutesPerDay) {
    fix = `<button class="btn sm primary" data-action="apply-extra" data-minutes="${f.extraMinutesPerDay}">${icon('plus', 13)} ${t('Study {n} min more per day', { n: f.extraMinutesPerDay })}</button>`;
  } else if (f.missing > 0) {
    fix = `<span class="muted small">${t('Even 2 more hours a day would not be enough. Pause a subject you are ahead in, add study days, or lower the difficulty of other subjects.')}</span>`;
  }
  return `<div class="outlook ${f.status}">
    <span class="track ${f.status}">${icon(f.status === 'ok' ? 'check' : 'alert', 13)} ${trackLabel(f.status)}</span>
    <span class="outlook-text">${text}</span>
    ${fix}
  </div>`;
}

export function renderExams(store) {
  const d = store.data;
  const now = Date.now();
  const today = startOfDay(now);
  const subjects = Object.entries(d.subjects).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const options = subjects.map(([k, s]) => `<option value="${esc(k)}">${esc(s.name)}</option>`).join('');

  const exams = [...d.exams].sort((a, b) => a.date - b.date);
  const upcoming = exams.filter((e) => e.date > now);
  const past = exams.filter((e) => e.date <= now);

  const examCard = (e) => {
    const s = d.subjects[e.subject] || { name: e.subject, color: '#6272a4' };
    const days = Math.round((startOfDay(e.date) - today) / DAY);
    const before = d.sessions.filter((x) => x.subject === e.subject && x.start > now && x.end <= e.date && x.status === 'planned');
    const min = before.reduce((a, x) => a + (x.end - x.start) / MIN, 0);
    const units = d.units.filter((u) => u.subject === e.subject);
    const mastery = units.length ? units.reduce((a, u) => a + (u.mastery ?? 0), 0) / units.length : 0;
    const isPast = e.date <= now;
    return `<div class="exam-card card ${isPast ? 'past' : ''}" style="--c:${s.color}">
      <div class="ec-count ${!isPast && days <= 3 ? 'hot' : ''}"><b>${isPast ? icon('check', 20) : days}</b><small>${isPast ? t('past') : days === 1 ? t('day left') : t('days left')}</small></div>
      <div class="ec-body">
        <div class="ec-top"><span class="chip" style="--c:${s.color}">${esc(s.name)}</span><span class="muted small">${fmt.full.format(e.date)} · ${hhmm(e.date)}</span></div>
        <h3>${esc(e.title)}</h3>
        ${isPast ? '' : `<div class="ec-stats">
          <span>${icon('calendar', 13)} ${t('{n} sessions planned in the next {h} days ({t})', { n: before.length, h: d.settings.horizonDays, t: duration(min) })}</span>
          <span>${icon('cap', 13)} ${t('{p}% of the checklists ticked', { p: Math.round(mastery * 100) })}</span>
        </div>
        <div class="bar"><span style="width:${Math.round(mastery * 100)}%;background:${s.color}"></span></div>
        ${outlook(d, e)}`}
      </div>
      <button class="icon-btn danger" data-action="delete-exam" data-id="${e.id}" title="${t('Remove')}">${icon('trash', 16)}</button>
    </div>`;
  };

  const suggestions = (d.examSuggestions || []).length ? `
    <div class="card panel suggestions">
      <div class="panel-head"><h3>${icon('sparkles', 16)} ${t('Found in your timetable')}</h3><span class="muted small">${t('These events look like exams')}</span></div>
      ${d.examSuggestions.map((x) => `
        <div class="suggestion" style="--c:${d.subjects[x.subject]?.color || '#6272a4'}">
          <span class="sug-bar"></span>
          <span class="sug-main"><b>${esc(x.title)}</b><small>${esc(subjectName(d, x.subject))} · ${fmt.full.format(x.date)} · ${hhmm(x.date)}</small></span>
          <button class="btn sm primary" data-action="exam-suggestion" data-id="${esc(x.id)}" data-accept="true">${icon('plus', 13)} ${t('Add')}</button>
          <button class="btn sm ghost" data-action="exam-suggestion" data-id="${esc(x.id)}" data-accept="false">${t('Not an exam')}</button>
        </div>`).join('')}
    </div>` : '';

  const busy = [...d.busy].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'weekly' ? -1 : 1) || (a.weekday ?? 0) - (b.weekday ?? 0) || (a.start > b.start ? 1 : -1));
  const busyRows = busy.length ? busy.map((b) => `
    <div class="busy-row">
      <span class="busy-icon">${icon(b.kind === 'weekly' ? 'repeat' : 'calendar', 15)}</span>
      <span class="busy-main"><b>${esc(b.title)}</b><small>${b.kind === 'weekly' ? `${t('Every {day}', { day: weekdayName(Number(b.weekday)) })} · ${b.start} – ${b.end}` : `${fmt.dateTime.format(b.start)} → ${new Date(b.end).toDateString() === new Date(b.start).toDateString() ? hhmm(b.end) : fmt.dateTime.format(b.end)}`}</small></span>
      <button class="icon-btn danger" data-action="delete-busy" data-id="${b.id}" title="${t('Remove')}">${icon('trash', 15)}</button>
    </div>`).join('') : `<p class="muted small">${t('No busy blocks. Add your job, sport or anything else that should never get a study session.')}</p>`;

  const defaultDate = ymd(addDays(today, 14));

  return `
  <div class="two-col">
    <div class="stack">
      ${suggestions}
      <div class="stack">${upcoming.map(examCard).join('') || `<div class="card empty-sm muted">${t('No upcoming exam yet.')}</div>`}</div>
      <form class="card form-card" data-form="exam">
        <h3>${icon('target', 18)} ${t('Add an exam')}</h3>
        <p class="muted small">${t('The closer an exam, the more its subject is planned. In the last 7 days, exam-prep sessions (past papers, weakest chapters) are added.')}</p>
        <div class="form-grid">
          <label>${t('Subject')}<select class="input" name="subject" required>${options}</select></label>
          <label>${t('Title')}<input class="input" name="title" placeholder="${t('Final exam, midterm…')}" required></label>
          <label>${t('Date')}<input class="input" type="date" name="date" value="${defaultDate}" required></label>
          <label>${t('Time')}<input class="input" type="time" name="time" value="09:00" required></label>
        </div>
        <button class="btn primary" type="submit" ${subjects.length ? '' : 'disabled'}>${icon('plus', 16)} ${t('Add exam')}</button>
      </form>
      ${past.length ? `<details class="past-exams"><summary class="muted small">${t('Past exams ({n})', { n: past.length })}</summary><div class="stack">${past.map(examCard).join('')}</div></details>` : ''}
    </div>
    <div class="stack">
      <form class="card form-card" data-form="busy">
        <h3>${icon('coffee', 18)} ${t('Time off & busy blocks')}</h3>
        <p class="muted small">${t('No study session is ever placed on these. A block of 2 hours or more (a work day, say) counts like a day of classes.')}</p>
        <div class="seg" role="radiogroup">
          <label><input type="radio" name="kind" value="weekly" checked><span>${t('Every week')}</span></label>
          <label><input type="radio" name="kind" value="once"><span>${t('One time')}</span></label>
        </div>
        <div class="form-grid">
          <label class="full">${t('Title')}<input class="input" name="title" placeholder="${t('Sport, job, family…')}" required></label>
          <label class="weekly-only">${t('Day')}<select class="input" name="weekday">${[1, 2, 3, 4, 5, 6, 0].map((w) => `<option value="${w}">${weekdayName(w)}</option>`).join('')}</select></label>
          <label class="once-only" hidden>${t('Date')}<input class="input" type="date" name="date" value="${ymd(addDays(today, 1))}"></label>
          <label>${t('From')}<input class="input" type="time" name="start" value="18:00" required></label>
          <label>${t('To')}<input class="input" type="time" name="end" value="20:00" required></label>
        </div>
        <button class="btn primary" type="submit">${icon('plus', 16)} ${t('Add')}</button>
      </form>
      <div class="card panel"><div class="panel-head"><h3>${t('Blocks')}</h3></div>${busyRows}</div>
    </div>
  </div>`;
}

export { WEEKDAYS };
