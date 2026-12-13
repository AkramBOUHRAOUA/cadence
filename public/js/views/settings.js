import { esc, icon, fmt } from '../util.js';
import { api } from '../api.js';
import { run, toast, store as appStore } from '../app.js';

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];

const num = (key, label, unit, s, hint = '') => `
  <label class="field">
    <span class="field-label">${label}${hint ? `<small>${hint}</small>` : ''}</span>
    <span class="input-unit"><input class="input" type="number" min="0" step="5" data-setting="${key}" value="${esc(s[key])}"><em>${unit}</em></span>
  </label>`;

const time = (key, label, s) => `
  <label class="field"><span class="field-label">${label}</span><input class="input" type="time" data-setting="${key}" value="${esc(s[key])}"></label>`;

export function renderSettings(store) {
  const d = store.data;
  const s = d.settings;
  const tt = d.timetable;
  const sources = tt.sources.map((src) => `
    <div class="source ${src.ok ? 'ok' : 'err'}">
      <span class="dot ${src.ok ? 'ok' : 'warn'}"></span>
      <span class="source-url" title="${esc(src.url)}">${esc(src.url.replace(/^https?:\/\//, '').slice(0, 64))}${src.url.length > 70 ? '…' : ''}</span>
      <span class="muted small">${src.ok ? `${src.count} events` : esc(src.error)}</span>
    </div>`).join('');

  return `
  <div class="settings">
    <section class="card form-card">
      <h3>${icon('vault', 18)} Obsidian vault</h3>
      <p class="muted small">Each subject is a folder; each chapter is a note in its <code>${esc(s.unitsFolder)}/</code> subfolder. The checklist under the heading <b>${esc(s.checklistHeading)}</b> is your progress: ticks are read from and written to the note.</p>
      <div class="form-grid">
        <label class="field full"><span class="field-label">Vault folder</span>
          <span class="input-action"><input class="input" data-setting="vaultPath" value="${esc(s.vaultPath)}" placeholder="~/Documents/MyVault">
          ${window.cadence?.desktop ? '<button class="btn ghost sm" type="button" data-pick-vault>Browse…</button>' : ''}
          <button class="btn ghost sm" type="button" data-check-vault>Check</button></span>
          <small class="field-msg" id="vaultMsg">${d.vault.ok ? `${icon('check', 12)} ${d.vault.count} chapters found in ${esc(d.vault.root)}` : esc(d.vault.error || '')}</small>
        </label>
        <label class="field"><span class="field-label">Chapter subfolder</span><input class="input" data-setting="unitsFolder" value="${esc(s.unitsFolder)}"></label>
        <label class="field"><span class="field-label">Checklist heading</span><input class="input" data-setting="checklistHeading" value="${esc(s.checklistHeading)}"></label>
        <label class="field check-field full"><input type="checkbox" data-setting="exportNote" ${s.exportNote ? 'checked' : ''}>
          <span>Write the plan to <code>${esc(s.noteFolder)}/Planning.md</code> in the vault. Ticking a session there marks it done here.</span></label>
      </div>
    </section>

    <section class="card form-card">
      <h3>${icon('calendar', 18)} Timetable</h3>
      <p class="muted small"><b>ADE (AMU ENT):</b> open your timetable, click <b>Export agenda</b> / the export icon, choose iCal and copy the link. Any <code>.ics</code> link works (one per line): the server fetches it, so it stays in sync.</p>
      <label class="field full"><span class="field-label">Calendar links</span>
        <textarea class="input mono" rows="3" data-setting="calendarUrls" placeholder="https://ade-web…/anonymous_cal.jsp?resources=…&calType=ical">${esc(s.calendarUrls.join('\n'))}</textarea></label>
      ${sources ? `<div class="sources">${sources}</div>` : ''}
      <div class="row-between">
        <span class="muted small">${tt.fetchedAt ? `Last sync ${fmt.dateTime.format(tt.fetchedAt)}` : 'Never synced'} · ${tt.events.length} events loaded</span>
        <div class="row">
          ${num('refreshHours', '', 'h', s).replace('<span class="field-label"></span>', '<span class="field-label">Auto-refresh every</span>')}
          <button class="btn ghost sm" data-action="refresh-timetable">${icon('refresh', 14)} Refresh now</button>
        </div>
      </div>
      <div class="upload-row">
        <label class="btn ghost sm">${icon('upload', 14)} Import an .ics file<input type="file" accept=".ics,text/calendar" data-upload hidden></label>
        ${tt.uploaded ? `<span class="muted small">An imported file is in use.</span><button class="link small danger" data-action="remove-upload">Remove it</button>` : '<span class="muted small">Use this if you cannot get a link.</span>'}
      </div>
    </section>

    <section class="card form-card">
      <h3>${icon('clock', 18)} Study rhythm</h3>
      <div class="field"><span class="field-label">Study days</span>
        <div class="day-chips">${DAYS.map(([v, l]) => `<label class="day-chip"><input type="checkbox" data-day="${v}" ${s.studyDays.includes(v) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      </div>
      <div class="form-grid four">
        ${time('dayStart', 'Day starts', s)}
        ${time('dayEnd', 'Day ends', s)}
        ${time('lunchStart', 'Lunch from', s)}
        ${time('lunchEnd', 'Lunch to', s)}
      </div>
      <div class="form-grid four">
        ${num('sessionMinutes', 'Learn session', 'min', s)}
        ${num('reviewMinutes', 'Review session', 'min', s)}
        ${num('breakMinutes', 'Break between', 'min', s)}
        ${num('bufferMinutes', 'Gap around class', 'min', s)}
      </div>
      <div class="form-grid four">
        ${num('maxMinutesClassDay', 'Max on class days', 'min', s)}
        ${num('maxMinutesFreeDay', 'Max on free days', 'min', s)}
        ${num('maxPerSubjectPerDay', 'Per subject / day', 'sessions', s)}
        ${num('horizonDays', 'Plan ahead', 'days', s)}
      </div>
    </section>

    ${window.cadence?.desktop ? `<section class="card form-card">
      <h3>${icon('sparkles', 18)} Desktop app</h3>
      <div class="form-grid">
        ${num('notifyMinutes', 'Notify before a session', 'min', s, '0 turns notifications off')}
        <div></div>
        <label class="field check-field full"><input type="checkbox" data-setting="launchAtLogin" ${s.launchAtLogin ? 'checked' : ''}>
          <span>Start Cadence when I log in (in the background, in the tray)</span></label>
        <label class="field check-field full"><input type="checkbox" data-setting="closeToTray" ${s.closeToTray ? 'checked' : ''}>
          <span>Closing the window keeps Cadence running in the tray, so reminders and re-planning keep working</span></label>
      </div>
    </section>` : ''}

    <section class="card form-card about">
      <h3>${icon('sparkles', 18)} How the planner decides</h3>
      <ul class="muted small">
        <li>Chapters are learnt <b>in order</b> within a subject, interleaving subjects across the day.</li>
        <li>A chapter needs 1–4 learn sessions depending on its length; once its checklist is fully ticked it moves to <b>spaced reviews</b> after 1, 3, 7, 14 and 30 days.</li>
        <li>Priority grows with <b>exam proximity</b>, subject <b>difficulty</b>, <b>missed</b> sessions, time since the subject was last studied, and a class of that subject in the last 2 days.</li>
        <li>A session not ticked by the end of its slot becomes <b>missed</b> and the plan rebuilds itself. Pin a session to keep it in place.</li>
      </ul>
    </section>
  </div>`;
}

export function bindSettings(root) {
  const save = (patch, msg = 'Saved') => run(api.settings(patch), msg);

  root.querySelectorAll('[data-setting]').forEach((el) => {
    el.addEventListener('change', () => {
      const key = el.dataset.setting;
      let value;
      if (el.type === 'checkbox') value = el.checked;
      else if (key === 'calendarUrls') value = el.value.split('\n').map((x) => x.trim()).filter(Boolean);
      else if (el.type === 'number') value = Number(el.value);
      else value = el.value;
      save({ [key]: value }, key === 'calendarUrls' ? 'Saved: fetching the timetable…' : 'Saved');
    });
  });

  root.querySelectorAll('[data-day]').forEach((el) => {
    el.addEventListener('change', () => {
      const days = [...root.querySelectorAll('[data-day]:checked')].map((x) => Number(x.dataset.day));
      save({ studyDays: days });
    });
  });

  root.querySelector('[data-pick-vault]')?.addEventListener('click', async () => {
    const dir = await window.cadence.pickFolder();
    if (!dir) return;
    root.querySelector('[data-setting="vaultPath"]').value = dir;
    save({ vaultPath: dir }, 'Vault connected');
  });

  root.querySelector('[data-check-vault]')?.addEventListener('click', async () => {
    const input = root.querySelector('[data-setting="vaultPath"]');
    const msg = root.querySelector('#vaultMsg');
    try {
      const r = await api.checkVault(input.value, appStore.data.settings.unitsFolder);
      msg.innerHTML = r.ok
        ? `${icon('check', 12)} ${r.count} chapters in ${r.subjects.length} subjects: ${esc(r.subjects.join(', '))}`
        : esc(r.error);
      msg.className = `field-msg ${r.ok ? 'ok' : 'err'}`;
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  root.querySelector('[data-upload]')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    run(api.upload(text), `Imported ${file.name}`);
  });
}

export { toast };
