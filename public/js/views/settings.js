import { esc, icon, fmt } from '../util.js';
import { api } from '../api.js';
import { run, toast, store as appStore } from '../app.js';
import { t } from '../i18n.js';
import { weekdayName } from './exams.js';

const DAYS = [1, 2, 3, 4, 5, 6, 0];

const num = (key, label, unit, s, hint = '') => `
  <label class="field">
    <span class="field-label">${label}${hint ? `<small>${hint}</small>` : ''}</span>
    <span class="input-unit"><input class="input" type="number" min="0" step="5" data-setting="${key}" value="${esc(s[key])}"><em>${unit}</em></span>
  </label>`;

const time = (key, label, s) => `
  <label class="field"><span class="field-label">${label}</span><input class="input" type="time" data-setting="${key}" value="${esc(s[key])}"></label>`;

const select = (key, label, s, options) => `
  <label class="field"><span class="field-label">${label}</span>
    <select class="input" data-setting="${key}" data-type="${typeof s[key]}">${options.map(([v, l]) => `<option value="${esc(v)}" ${String(s[key]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>
  </label>`;

const check = (key, text, s) => `
  <label class="field check-field full"><input type="checkbox" data-setting="${key}" ${s[key] ? 'checked' : ''}><span>${text}</span></label>`;

const THEMES = [
  { id: 'dracula', name: 'Dracula', desc: 'Dark, colourful, the original look' },
  { id: 'light', name: 'Professional light', desc: 'Clean and bright, for daytime' },
  { id: 'dark', name: 'Professional dark', desc: 'Sober dark grey with a blue accent' },
];

export function renderSettings(store) {
  const d = store.data;
  const s = d.settings;
  const tt = d.timetable;
  const desktop = !!window.cadence?.desktop;
  const sources = tt.sources.map((src) => `
    <div class="source ${src.ok ? 'ok' : 'err'}">
      <span class="dot ${src.ok ? 'ok' : 'warn'}"></span>
      <span class="source-url" title="${esc(src.url)}">${esc(src.url.replace(/^https?:\/\//, '').slice(0, 64))}${src.url.length > 70 ? '…' : ''}</span>
      <span class="muted small">${src.ok ? t('{n} events', { n: src.count }) : esc(src.error)}</span>
    </div>`).join('');

  const themes = THEMES.map((th) => `
    <button class="theme-card ${s.theme === th.id ? 'on' : ''}" data-action="set-theme" data-theme="${th.id}">
      <span class="theme-preview" data-preview="${th.id}"><i></i><i></i><i></i><b></b></span>
      <span class="theme-name">${t(th.name)}</span>
      <small>${t(th.desc)}</small>
    </button>`).join('');

  const up = store.update;
  let updateRow = '';
  if (desktop) {
    const status = !up ? t('Not checked yet')
      : up.error ? t('Could not check: {e}', { e: esc(up.error) })
      : up.available ? t('Version {v} is available', { v: esc(up.version) })
      : t('You have the latest version');
    updateRow = `
      <div class="row-between update-row">
        <span class="small"><b>Cadence ${esc(store.version || '')}</b> <span class="muted">· ${status}</span></span>
        <div class="row">
          ${up?.available ? `<button class="btn sm primary" data-action="update-install">${icon('download', 14)} ${up.installLabel ? t(up.installLabel) : t('Install')}</button>` : ''}
          <button class="btn sm ghost" data-action="update-check">${icon('refresh', 14)} ${t('Check now')}</button>
        </div>
      </div>`;
  }

  return `
  <div class="settings">
    <section class="card form-card">
      <h3>${icon('palette', 18)} ${t('Appearance')}</h3>
      <div class="theme-grid">${themes}</div>
      <div class="form-grid">
        ${select('language', t('Language'), s, [['en', 'English'], ['fr', 'Français']])}
      </div>
    </section>

    <section class="card form-card">
      <h3>${icon('vault', 18)} ${t('Obsidian vault')}</h3>
      <p class="muted small">${t('Each subject is a folder; each chapter is a note in its <code>{folder}/</code> subfolder. The checklist under the heading <b>{heading}</b> is your progress: ticks are read from and written to the note.', { folder: esc(s.unitsFolder), heading: esc(s.checklistHeading) })}</p>
      <div class="form-grid">
        <label class="field full"><span class="field-label">${t('Vault folder')}</span>
          <span class="input-action"><input class="input" data-setting="vaultPath" value="${esc(s.vaultPath)}" placeholder="~/Documents/MyVault">
          ${desktop ? `<button class="btn ghost sm" type="button" data-pick-vault>${t('Browse…')}</button>` : ''}
          <button class="btn ghost sm" type="button" data-check-vault>${t('Check')}</button></span>
          <small class="field-msg" id="vaultMsg">${d.vault.ok ? `${icon('check', 12)} ${t('{n} chapters found in {root}', { n: d.vault.count, root: esc(d.vault.root) })}` : esc(d.vault.error || '')}</small>
        </label>
        <label class="field"><span class="field-label">${t('Chapter subfolder')}</span><input class="input" data-setting="unitsFolder" value="${esc(s.unitsFolder)}"></label>
        <label class="field"><span class="field-label">${t('Checklist heading')}</span><input class="input" data-setting="checklistHeading" value="${esc(s.checklistHeading)}"></label>
        ${check('exportNote', t('Write the plan to <code>{file}</code> in the vault. Ticking a session there marks it done here.', { file: `${esc(s.noteFolder)}/Planning.md` }), s)}
      </div>
    </section>

    <section class="card form-card">
      <h3>${icon('calendar', 18)} ${t('Timetable')}</h3>
      <p class="muted small">${t('<b>ADE:</b> open your timetable, click <b>Export agenda</b> or the export icon, choose iCal and copy the link. Any <code>.ics</code> link works, one per line.')}</p>
      <label class="field full"><span class="field-label">${t('Calendar links')}</span>
        <textarea class="input mono" rows="3" data-setting="calendarUrls" placeholder="https://…/calendar.ics">${esc(s.calendarUrls.join('\n'))}</textarea></label>
      ${sources ? `<div class="sources">${sources}</div>` : ''}
      <div class="row-between">
        <span class="muted small">${tt.fetchedAt ? t('Last sync {date}', { date: fmt.dateTime.format(tt.fetchedAt) }) : t('Never synced')} · ${t('{n} events loaded', { n: tt.events.length })}</span>
        <div class="row">
          ${num('refreshHours', '', 'h', s).replace('<span class="field-label"></span>', `<span class="field-label">${t('Auto-refresh every')}</span>`)}
          <button class="btn ghost sm" data-action="refresh-timetable">${icon('refresh', 14)} ${t('Refresh now')}</button>
        </div>
      </div>
      <div class="upload-row">
        <label class="btn ghost sm">${icon('upload', 14)} ${t('Import an .ics file')}<input type="file" accept=".ics,text/calendar" data-upload hidden></label>
        ${tt.uploaded ? `<span class="muted small">${t('An imported file is in use.')}</span><button class="link small danger" data-action="remove-upload">${t('Remove it')}</button>` : `<span class="muted small">${t('Use this if you cannot get a link.')}</span>`}
      </div>
    </section>

    <section class="card form-card">
      <h3>${icon('clock', 18)} ${t('Study rhythm')}</h3>
      <div class="field"><span class="field-label">${t('Study days')}</span>
        <div class="day-chips">${DAYS.map((v) => `<label class="day-chip"><input type="checkbox" data-day="${v}" ${s.studyDays.includes(v) ? 'checked' : ''}><span>${esc(weekdayName(v).slice(0, 3))}</span></label>`).join('')}</div>
      </div>
      <div class="form-grid four">
        ${time('dayStart', t('Day starts'), s)}
        ${time('dayEnd', t('Day ends'), s)}
        ${time('lunchStart', t('Lunch from'), s)}
        ${time('lunchEnd', t('Lunch to'), s)}
      </div>
      <div class="form-grid four">
        ${num('sessionMinutes', t('Learn session'), 'min', s)}
        ${num('reviewMinutes', t('Review session'), 'min', s)}
        ${num('breakMinutes', t('Break between'), 'min', s)}
        ${num('bufferMinutes', t('Gap around class'), 'min', s)}
      </div>
      <div class="form-grid four">
        ${num('maxMinutesClassDay', t('Max on class days'), 'min', s)}
        ${num('maxMinutesFreeDay', t('Max on free days'), 'min', s)}
        ${num('maxPerSubjectPerDay', t('Per subject / day'), t('sessions'), s)}
        ${num('horizonDays', t('Plan ahead'), t('days'), s)}
      </div>
    </section>

    <section class="card form-card">
      <h3>${icon('sliders', 18)} ${t('Preferences')}</h3>
      <div class="form-grid four">
        ${select('preferredTime', t('I study best'), s, [['any', t('Any time')], ['morning', t('In the morning')], ['afternoon', t('In the afternoon')], ['evening', t('In the evening')]])}
        ${select('lightDay', t('Lighter day'), s, [[-1, t('None')], ...DAYS.map((w) => [w, esc(weekdayName(w))])])}
        ${num('lightDayMinutes', t('Max on the lighter day'), 'min', s)}
        ${num('maxReviewsInRow', t('Reviews in a row'), t('max'), s)}
      </div>
      <p class="muted small">${t('The preferred part of the day is filled first. The lighter day gets a lower limit, and reviews are broken up with other work after the number you set.')}</p>
    </section>

    <section class="card form-card">
      <h3>${icon('cards', 18)} ${t('Flashcards')}</h3>
      <p class="muted small">${t('Cadence reads the cards of the Spaced Repetition plugin (<code>question::answer</code> and <code>?</code> blocks) and their review dates, and plans a short session on the days cards are due.')}</p>
      <div class="form-grid four">
        ${check('flashcards', t('Plan flashcard sessions'), s)}
        ${num('flashcardMinutes', t('Session length'), 'min', s)}
        ${num('newCardsPerDay', t('New cards per day'), t('cards'), s)}
      </div>
    </section>

    ${desktop ? `<section class="card form-card">
      <h3>${icon('sparkles', 18)} ${t('Desktop app')}</h3>
      <div class="form-grid">
        ${num('notifyMinutes', t('Notify before a session'), 'min', s, t('0 turns notifications off'))}
        <div></div>
        ${check('launchAtLogin', t('Start Cadence when I log in (in the background, in the tray)'), s)}
        ${check('closeToTray', t('Closing the window keeps Cadence running in the tray, so reminders and re-planning keep working'), s)}
        ${check('checkUpdates', t('Check for new versions on GitHub'), s)}
      </div>
      ${updateRow}
    </section>` : ''}

    <section class="card form-card about">
      <h3>${icon('sparkles', 18)} ${t('How the planner decides')}</h3>
      <ul class="muted small">
        <li>${t('Chapters are learnt <b>in order</b> within a subject, interleaving subjects across the day.')}</li>
        <li>${t('A chapter needs 1 to 4 learn sessions depending on its length; once its checklist is fully ticked it moves to <b>spaced reviews</b> after 1, 3, 7, 14 and 30 days.')}</li>
        <li>${t('Priority grows with <b>exam proximity</b>, subject <b>difficulty</b>, <b>missed</b> sessions, time since the subject was last studied, and a class of that subject in the last 2 days.')}</li>
        <li>${t('A session not ticked by the end of its slot becomes <b>missed</b> and the plan rebuilds itself. Drag a session to move it, or pin it to keep it in place.')}</li>
      </ul>
    </section>
  </div>`;
}

export function bindSettings(root) {
  const save = (patch, msg = t('Saved')) => run(api.settings(patch), msg);

  root.querySelectorAll('[data-setting]').forEach((el) => {
    el.addEventListener('change', () => {
      const key = el.dataset.setting;
      let value;
      if (el.type === 'checkbox') value = el.checked;
      else if (key === 'calendarUrls') value = el.value.split('\n').map((x) => x.trim()).filter(Boolean);
      else if (el.type === 'number' || el.dataset.type === 'number') value = Number(el.value);
      else value = el.value;
      save({ [key]: value }, key === 'calendarUrls' ? t('Saved: fetching the timetable…') : t('Saved'));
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
    save({ vaultPath: dir }, t('Vault connected'));
  });

  root.querySelector('[data-check-vault]')?.addEventListener('click', async () => {
    const input = root.querySelector('[data-setting="vaultPath"]');
    const msg = root.querySelector('#vaultMsg');
    try {
      const r = await api.checkVault(input.value, appStore.data.settings.unitsFolder);
      msg.innerHTML = r.ok
        ? `${icon('check', 12)} ${t('{n} chapters in {m} subjects: {list}', { n: r.count, m: r.subjects.length, list: esc(r.subjects.join(', ')) })}`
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
    run(api.upload(text), t('Imported {name}', { name: file.name }));
  });
}

export { toast };
