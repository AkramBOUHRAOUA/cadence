import { esc, icon, ring, relDays, hhmm, STATE_LABEL, KIND_LABEL, obsidianUrl, shortTitle } from '../util.js';
import { t } from '../i18n.js';

export function renderCourses(store) {
  const d = store.data;
  const now = Date.now();
  if (!d.vault.ok) {
    return `<div class="empty card">
      ${icon('vault', 36)}
      <h2>${t('No vault connected')}</h2>
      <p>${esc(d.vault.error || '')}</p>
      <p class="muted">${t('Cadence looks for chapter notes in {path}.', { path: `<code>&lt;vault&gt;/&lt;subject&gt;/${esc(d.settings.unitsFolder)}/*.md</code>` })}</p>
      <button class="btn primary" data-action="goto" data-view="settings">${t('Connect a vault')}</button>
    </div>`;
  }
  const bySubject = {};
  for (const u of d.units) (bySubject[u.subject] ??= []).push(u);
  const totalItems = d.units.reduce((a, u) => a + u.total, 0);
  const checkedItems = d.units.reduce((a, u) => a + u.checked, 0);
  const mastered = d.units.filter((u) => u.mastery === 1).length;
  const planned = d.sessions.filter((s) => s.status === 'planned' && s.start > now);
  const plannedMin = planned.reduce((a, s) => a + (s.end - s.start) / 60000, 0);

  const summary = `
    <div class="summary">
      <div class="sum card"><div class="ring-wrap">${ring(totalItems ? checkedItems / totalItems : 0, 58, 6, 'url(#gradRing)')}<span>${totalItems ? Math.round((checkedItems / totalItems) * 100) : 0}%</span></div>
        <div><b>${checkedItems}/${totalItems}</b><small>${t('checklist items ticked')}</small></div></div>
      <div class="sum card"><div class="sum-icon">${icon('cap', 22)}</div><div><b>${mastered}/${d.units.length}</b><small>${t('chapters mastered')}</small></div></div>
      <div class="sum card"><div class="sum-icon">${icon('calendar', 22)}</div><div><b>${planned.length}</b><small>${t('sessions planned · {h} h', { h: Math.round(plannedMin / 60) })}</small></div></div>
      <div class="sum card"><div class="sum-icon">${icon('book', 22)}</div><div><b>${Object.keys(bySubject).length}</b><small>${t('subjects in {vault}', { vault: `<code>${esc(d.vault.name)}</code>` })}</small></div></div>
    </div>`;

  const cards = Object.entries(bySubject).map(([key, units]) => subjectCard(d, store, key, units, now)).join('');
  return `${summary}<div class="subjects">${cards}</div>`;
}

function subjectCard(d, store, key, units, now) {
  const s = d.subjects[key] || { name: key, color: '#6272a4', difficulty: 3, enabled: true, keywords: [] };
  const items = units.reduce((a, u) => a + u.total, 0);
  const checked = units.reduce((a, u) => a + u.checked, 0);
  const pct = items ? checked / items : 0;
  const exam = d.exams.filter((e) => e.subject === key && e.date > now).sort((a, b) => a.date - b.date)[0];
  const nextSession = d.sessions.filter((x) => x.subject === key && x.status === 'planned' && x.end > now).sort((a, b) => a.start - b.start)[0];
  const classes = d.timetable.events.filter((c) => c.subject === key).length;
  const open = store.openSubjects.has(key);
  const dots = [1, 2, 3, 4, 5].map((v) => `<button class="diff ${v <= s.difficulty ? 'on' : ''}" data-action="difficulty" data-subject="${esc(key)}" data-value="${v}" title="${t('Difficulty {v}/5', { v })}"></button>`).join('');

  const rows = units.map((u) => {
    const st = u.status;
    const p = u.total ? u.checked / u.total : (st.state === 'mastered' ? 1 : 0);
    return `<button class="unit-row" data-action="open-unit" data-id="${esc(u.id)}">
      <span class="unit-num">${u.order < 999 ? String(u.order).padStart(2, '0') : '·'}</span>
      <span class="unit-main">
        <span class="unit-title">${esc(shortTitle(u.title))}</span>
        <span class="unit-sub">
          <span class="state-chip ${st.state}">${STATE_LABEL[st.state]}</span>
          ${st.nextSession ? `<span>${KIND_LABEL[st.nextSession.kind]} ${relDays(st.nextSession.start, now)} ${hhmm(st.nextSession.start)}</span>` : ''}
          ${st.missed ? `<span class="missed-tag">${st.missed} missed</span>` : ''}
        </span>
      </span>
      <span class="unit-prog"><span class="bar"><span style="width:${Math.round(p * 100)}%"></span></span><small>${u.total ? `${u.checked}/${u.total}` : '—'}</small></span>
    </button>`;
  }).join('');

  return `<section class="subject card ${s.enabled ? '' : 'disabled'}" style="--c:${s.color}">
    <header class="subject-head">
      <div class="ring-wrap sm">${ring(pct, 46, 5, s.color)}<span>${Math.round(pct * 100)}</span></div>
      <div class="subject-title">
        <h3>${esc(s.name)}</h3>
        <div class="subject-meta">
          <span class="mono">${esc(key)}</span>
          ${exam ? `<span class="exam-tag">${icon('target', 12)} ${esc(exam.title)} ${relDays(exam.date, now)}</span>` : ''}
          ${nextSession ? `<span>${icon('clock', 12)} ${t('next')} ${relDays(nextSession.start, now)} ${hhmm(nextSession.start)}</span>` : ''}
        </div>
      </div>
      <button class="toggle ${s.enabled ? 'on' : ''}" data-action="toggle-subject" data-subject="${esc(key)}" data-enabled="${s.enabled}" title="${s.enabled ? t('Planned: click to pause this subject') : t('Paused: click to plan it again')}"><span></span></button>
    </header>
    <div class="subject-controls">
      <div class="diff-wrap"><span class="muted small">${t('Difficulty')}</span><div class="diffs">${dots}</div></div>
      <button class="link small" data-action="expand-subject" data-subject="${esc(key)}">${icon('chevronDown', 13, open ? 'flip' : '')} ${t('Class matching')} ${classes ? `· ${t('{n} classes', { n: classes })}` : ''}</button>
    </div>
    ${open ? `<div class="keywords">
      <label class="small muted">${t('Keywords found in your timetable\'s class titles (comma-separated)')}</label>
      <input type="text" class="input" data-subject-keywords="${esc(key)}" value="${esc((s.keywords || []).join(', '))}" placeholder="${t('e.g. algorithms, data structures')}">
    </div>` : ''}
    <div class="units">${rows}</div>
    ${d.vault.ok ? `<a class="subject-open" href="${obsidianUrl(d.vault.name, units[0].file.split('/')[0])}">${icon('external', 12)} ${t('Open in Obsidian')}</a>` : ''}
  </section>`;
}
