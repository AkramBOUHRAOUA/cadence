import { esc, icon, fmt, duration, startOfDay, startOfWeek, addDays, MIN, DAY, shortTitle } from '../util.js';
import { t, tn } from '../i18n.js';
import { subjectName, subjectColor } from './week.js';

const RANGES = [7, 30, 90];

const minutesOf = (s) => s.actualMinutes ?? (s.end - s.start) / MIN;

function streaks(days) {
  // days: Set of startOfDay timestamps with at least one done session
  const sorted = [...days].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let prev = null;
  for (const d of sorted) {
    run = prev !== null && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

export function renderStats(store) {
  const d = store.data;
  const now = Date.now();
  const today = startOfDay(now);
  const range = store.statsRange || 30;
  const from = addDays(today, -(range - 1));

  const past = d.sessions.filter((s) => s.end <= now || s.status === 'done');
  const done = past.filter((s) => s.status === 'done');
  const inRange = (s) => s.start >= from && s.start < addDays(today, 1);
  const doneR = done.filter(inRange);
  const missedR = past.filter((s) => inRange(s) && (s.status === 'missed' || s.status === 'skipped'));
  const totalMin = doneR.reduce((a, s) => a + minutesOf(s), 0);
  const studyDays = new Set(doneR.map((s) => startOfDay(s.start)));
  const allDays = new Set(done.map((s) => startOfDay(s.start)));
  const best = streaks(allDays);
  const onTime = doneR.length + missedR.length ? Math.round((doneR.length / (doneR.length + missedR.length)) * 100) : null;
  const focused = doneR.filter((s) => s.actualMinutes);

  const tiles = `
    <div class="summary">
      <div class="sum card"><div class="sum-icon">${icon('clock', 22)}</div><div><b>${duration(totalMin)}</b><small>${t('studied in the last {n} days', { n: range })}</small></div></div>
      <div class="sum card"><div class="sum-icon">${icon('check', 22)}</div><div><b>${doneR.length}${onTime === null ? '' : ` <span class="muted sum-sub">· ${onTime}%</span>`}</b><small>${t('sessions done · share done on time')}</small></div></div>
      <div class="sum card"><div class="sum-icon">${icon('flame', 22)}</div><div><b>${tn(d.stats.streak, '{n} day', '{n} days')}</b><small>${t('current streak · best {n}', { n: best })}</small></div></div>
      <div class="sum card"><div class="sum-icon">${icon('chart', 22)}</div><div><b>${duration(studyDays.size ? totalMin / studyDays.size : 0)}</b><small>${t('average per study day ({n} days)', { n: studyDays.size })}</small></div></div>
    </div>`;

  const filter = `<div class="seg stats-range">${RANGES.map((r) => `<label><input type="radio" name="statsRange" value="${r}" data-action="stats-range" data-range="${r}" ${r === range ? 'checked' : ''}><span>${t('{n} days', { n: r })}</span></label>`).join('')}</div>`;

  return `
  <div class="stats">
    <div class="row-between stats-head"><span class="muted small">${t('Time counts the focus timer when you used it, the planned length otherwise.')}</span>${filter}</div>
    ${tiles}
    <div class="stats-grid">
      <section class="card panel">${weeklyChart(d, done, now)}</section>
      <section class="card panel">${subjectBars(d, doneR, missedR)}</section>
      <section class="card panel wide">${heatmap(done, now)}</section>
      <section class="card panel">${missedList(d, past.filter(inRange))}</section>
      <section class="card panel">${focusSummary(focused)}</section>
    </div>
  </div>`;
}

function weeklyChart(d, done, now) {
  const weeks = 12;
  const first = addDays(startOfWeek(now), -(weeks - 1) * 7);
  const data = [];
  for (let i = 0; i < weeks; i++) {
    const ws = addDays(first, i * 7);
    const we = addDays(ws, 7);
    const min = done.filter((s) => s.start >= ws && s.start < we).reduce((a, s) => a + minutesOf(s), 0);
    data.push({ ws, min });
  }
  const max = Math.max(60, ...data.map((x) => x.min));
  const niceMax = Math.ceil(max / 60 / 2) * 2 * 60; // round up to an even number of hours
  const W = 560;
  const H = 190;
  const padL = 34;
  const padB = 22;
  const plotH = H - padB - 8;
  const slot = (W - padL) / weeks;
  const bw = Math.min(26, slot - 10);
  const y = (m) => 8 + plotH - (m / niceMax) * plotH;
  const ticks = [0, niceMax / 2, niceMax];
  const grid = ticks.map((v) => `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid-line"/><text x="${padL - 8}" y="${y(v) + 4}" class="axis-label" text-anchor="end">${v / 60}h</text>`).join('');
  const bars = data.map((x, i) => {
    const cx = padL + slot * i + slot / 2;
    const h = (x.min / niceMax) * plotH;
    const label = `${t('Week of {date}', { date: fmt.dayMonth.format(x.ws) })}: ${duration(x.min)}`;
    const current = i === weeks - 1;
    return `<g class="bar-g">
      <rect x="${cx - slot / 2}" y="8" width="${slot}" height="${plotH}" class="hit"><title>${esc(label)}</title></rect>
      ${h > 0 ? `<path class="bar-mark ${current ? 'current' : ''}" d="${roundedTop(cx - bw / 2, y(x.min), bw, h, Math.min(4, h))}"><title>${esc(label)}</title></path>` : ''}
      ${i % 2 === (weeks - 1) % 2 ? `<text x="${cx}" y="${H - 6}" class="axis-label" text-anchor="middle">${esc(fmt.dayMonth.format(x.ws))}</text>` : ''}
    </g>`;
  }).join('');
  const total = data.reduce((a, x) => a + x.min, 0);
  return `<div class="panel-head"><h3>${t('Hours per week')}</h3><span class="muted small">${t('{t} over 12 weeks', { t: duration(total) })}</span></div>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('Hours per week'))}">${grid}${bars}</svg>`;
}

function roundedTop(x, y, w, h, r) {
  return `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h} Z`;
}

function subjectBars(d, doneR, missedR) {
  const rows = {};
  for (const s of doneR) (rows[s.subject] ??= { min: 0, missed: 0 }).min += minutesOf(s);
  for (const s of missedR) (rows[s.subject] ??= { min: 0, missed: 0 }).missed++;
  const list = Object.entries(rows).sort((a, b) => b[1].min - a[1].min);
  if (!list.length) return `<div class="panel-head"><h3>${t('By subject')}</h3></div><p class="muted small">${t('Nothing done in this period yet.')}</p>`;
  const max = Math.max(...list.map(([, r]) => r.min), 1);
  return `<div class="panel-head"><h3>${t('By subject')}</h3><span class="muted small">${t('time done · missed sessions')}</span></div>
    <div class="hbars">${list.map(([k, r]) => `
      <div class="hbar" title="${esc(`${subjectName(d, k)}: ${duration(r.min)}, ${tn(r.missed, '{n} missed', '{n} missed')}`)}">
        <span class="hbar-label"><i style="background:${subjectColor(d, k)}"></i>${esc(subjectName(d, k))}</span>
        <span class="hbar-track"><span style="width:${r.min ? Math.max(1.5, (r.min / max) * 100) : 0}%;background:${subjectColor(d, k)}"></span></span>
        <span class="hbar-value">${duration(r.min)}${r.missed ? ` <em>${r.missed}</em>` : ''}</span>
      </div>`).join('')}</div>`;
}

function heatmap(done, now) {
  const weeks = 26;
  const first = addDays(startOfWeek(now), -(weeks - 1) * 7);
  const per = {};
  for (const s of done) { const k = startOfDay(s.start); per[k] = (per[k] || 0) + minutesOf(s); }
  const level = (m) => (!m ? 0 : m < 30 ? 1 : m < 90 ? 2 : m < 180 ? 3 : 4);
  const cell = 15;
  const gap = 3;
  const padL = 30;
  const padT = 18;
  let cells = '';
  let months = '';
  let lastMonth = -1;
  for (let w = 0; w < weeks; w++) {
    const ws = addDays(first, w * 7);
    const m = new Date(ws).getMonth();
    if (m !== lastMonth) { months += `<text x="${padL + w * (cell + gap)}" y="11" class="axis-label">${esc(fmt.monthShort.format(ws))}</text>`; lastMonth = m; }
    for (let i = 0; i < 7; i++) {
      const day = addDays(ws, i);
      if (day > now) continue;
      const min = Math.round(per[day] || 0);
      cells += `<rect x="${padL + w * (cell + gap)}" y="${padT + i * (cell + gap)}" width="${cell}" height="${cell}" rx="3" class="hm l${level(min)}"><title>${esc(`${fmt.full.format(day)}: ${min ? duration(min) : t('nothing')}`)}</title></rect>`;
    }
  }
  const dayLabels = [0, 2, 4].map((i) => `<text x="0" y="${padT + i * (cell + gap) + 11}" class="axis-label">${esc(fmt.weekday.format(addDays(first, i)))}</text>`).join('');
  const W = padL + weeks * (cell + gap);
  const H = padT + 7 * (cell + gap);
  const legend = `<span class="hm-legend">${t('Less')} ${[0, 1, 2, 3, 4].map((l) => `<i class="hm l${l}"></i>`).join('')} ${t('More')}</span>`;
  return `<div class="panel-head"><h3>${t('Study days')}</h3>${legend}</div>
    <div class="heatmap-wrap"><svg class="chart heatmap" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(t('Study days'))}">${months}${dayLabels}${cells}</svg></div>`;
}

function missedList(d, sessions) {
  const per = {};
  for (const s of sessions) {
    if (!s.unitId || (s.status !== 'missed' && s.status !== 'skipped')) continue;
    (per[s.unitId] ??= { n: 0, subject: s.subject, title: s.title }).n++;
  }
  const list = Object.entries(per).sort((a, b) => b[1].n - a[1].n).slice(0, 6);
  return `<div class="panel-head"><h3>${t('Chapters you keep missing')}</h3></div>
    ${list.length ? `<div class="weak-list">${list.map(([id, x]) => `
      <button class="weak" data-action="open-unit" data-id="${esc(id)}">
        <span><i class="dot-c" style="background:${subjectColor(d, x.subject)}"></i>${esc(shortTitle(x.title))}</span>
        <span class="muted small">${tn(x.n, '{n} time', '{n} times')}</span>
      </button>`).join('')}</div>` : `<p class="muted small">${t('Nothing missed in this period. Nice.')}</p>`}`;
}

function focusSummary(focused) {
  if (!focused.length) {
    return `<div class="panel-head"><h3>${t('Focus timer')}</h3></div><p class="muted small">${t('Start a session with the focus timer and the time you really spent shows up here.')}</p>`;
  }
  const actual = focused.reduce((a, s) => a + s.actualMinutes, 0);
  const planned = focused.reduce((a, s) => a + (s.end - s.start) / MIN, 0);
  const pct = Math.round((actual / planned) * 100);
  return `<div class="panel-head"><h3>${t('Focus timer')}</h3><span class="muted small">${tn(focused.length, '{n} session', '{n} sessions')}</span></div>
    <div class="focus-sum">
      <div><b>${duration(actual)}</b><small>${t('measured')}</small></div>
      <div><b>${duration(planned)}</b><small>${t('planned')}</small></div>
      <div><b>${pct}%</b><small>${t('of the planned time')}</small></div>
    </div>`;
}

export { DAY };
