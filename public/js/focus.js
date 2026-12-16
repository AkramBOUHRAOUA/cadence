// Focus timer: a full-screen countdown for one session, or a small pill when
// minimised. The state (start, pauses) lives in the core, so it survives a restart.

import { esc, icon, duration, hhmm, MIN } from './util.js';
import { t } from './i18n.js';
import { subjectColor, subjectName, sessionLabel } from './views/week.js';
import { unitBody } from './drawer.js';

const pad = (n) => String(n).padStart(2, '0');

export function remainingMs(f, now = Date.now()) {
  const spent = f.elapsed + (f.runningSince ? now - f.runningSince : 0);
  return f.minutes * MIN - spent;
}

function clock(ms) {
  const neg = ms < 0;
  const s = Math.floor(Math.abs(ms) / 1000);
  return `${neg ? '+' : ''}${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

export function renderFocus(store) {
  const d = store.data;
  const f = d?.focus;
  const brk = store.breakUntil && store.breakUntil > Date.now() ? store.breakUntil : null;
  if (!f && !brk) return { html: '', mode: 'off' };

  if (!f && brk) {
    const next = d.sessions.find((s) => s.status === 'planned' && s.start > Date.now());
    return {
      mode: store.focusMin ? 'pill' : 'full',
      html: store.focusMin
        ? `<button class="focus-pill break" data-action="focus-expand">${icon('coffee', 15)}<span data-focus-clock>${clock(brk - Date.now())}</span></button>`
        : `<div class="focus-inner break">
            <div class="focus-top"><span class="chip">${t('Break')}</span><button class="icon-btn" data-action="focus-minimise" title="${t('Minimise')}">${icon('chevronDown', 18)}</button></div>
            <div class="focus-center">
              <div class="focus-ring">${ringSvg(1)}<span class="focus-clock" data-focus-clock>${clock(brk - Date.now())}</span></div>
              <h2>${t('Session done. Take a break.')}</h2>
              <p class="muted">${t('Stand up, drink some water, look away from the screen.')}</p>
              ${next ? `<p class="muted small">${t('Next: {title} at {time}', { title: esc(sessionLabel(next)), time: hhmm(next.start) })}</p>` : ''}
              <div class="focus-actions"><button class="btn ghost" data-action="break-end">${t('Skip the break')}</button></div>
            </div>
          </div>`,
    };
  }

  const s = d.sessions.find((x) => x.id === f.sessionId);
  if (!s) return { html: '', mode: 'off' };
  const c = subjectColor(d, s.subject);
  const rem = remainingMs(f);
  const paused = !f.runningSince;
  if (store.focusMin) {
    return {
      mode: 'pill',
      html: `<button class="focus-pill ${paused ? 'paused' : ''}" style="--c:${c}" data-action="focus-expand" title="${esc(sessionLabel(s))}">
        ${icon(paused ? 'pause' : 'clock', 15)}<span data-focus-clock>${clock(rem)}</span><small>${esc(subjectName(d, s.subject))}</small></button>`,
    };
  }
  const unit = s.unitId ? d.units.find((u) => u.id === s.unitId) : null;
  return {
    mode: 'full',
    html: `<div class="focus-inner" style="--c:${c}">
      <div class="focus-top">
        <span class="chip" style="--c:${c}">${esc(subjectName(d, s.subject))}</span>
        <button class="icon-btn" data-action="focus-minimise" title="${t('Minimise')}">${icon('chevronDown', 18)}</button>
      </div>
      <div class="focus-layout ${unit ? 'with-unit' : ''}">
        <div class="focus-center">
          <div class="focus-ring ${paused ? 'paused' : ''}">${ringSvg(Math.max(0, rem) / (f.minutes * MIN))}<span class="focus-clock" data-focus-clock>${clock(rem)}</span></div>
          <h2>${esc(sessionLabel(s))}</h2>
          <p class="muted">${t('{n} min session', { n: f.minutes })}${paused ? ` · <b>${t('Paused')}</b>` : ''}</p>
          <div class="focus-actions">
            ${paused
              ? `<button class="btn primary" data-action="focus-resume">${icon('play', 14)} ${t('Resume')}</button>`
              : `<button class="btn ghost" data-action="focus-pause">${icon('pause', 15)} ${t('Pause')}</button>`}
            <button class="btn success" data-action="focus-finish">${icon('check', 15)} ${t('Finish')}</button>
            <button class="btn ghost" data-action="focus-cancel" title="${t('Stop the timer without marking the session done')}">${icon('x', 15)} ${t('Cancel')}</button>
          </div>
          <p class="muted small">${t('When the time is up the session is marked done and the time you spent is saved.')}</p>
        </div>
        ${unit ? `<div class="focus-unit">${unitBody(d, unit)}</div>` : ''}
      </div>
    </div>`,
  };
}

function ringSvg(pct) {
  const size = 240;
  const stroke = 10;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--ring-track)" stroke-width="${stroke}" fill="none"/>
    <circle data-focus-arc cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--c, var(--accent))" stroke-width="${stroke}" fill="none" stroke-linecap="round"
      stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${(circ * (1 - pct)).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
  </svg>`;
}

/** Called every second: update the numbers in place without re-rendering. */
export function tickFocus(store, root) {
  const d = store.data;
  const f = d?.focus;
  const el = root.querySelector('[data-focus-clock]');
  if (f) {
    const rem = remainingMs(f);
    if (el) el.textContent = clock(rem);
    const arc = root.querySelector('[data-focus-arc]');
    if (arc) {
      const circ = Number(arc.getAttribute('stroke-dasharray'));
      arc.setAttribute('stroke-dashoffset', (circ * (1 - Math.max(0, rem) / (f.minutes * MIN))).toFixed(2));
    }
    return rem <= 0 && f.runningSince ? 'done' : null;
  }
  if (store.breakUntil) {
    const rem = store.breakUntil - Date.now();
    if (el) el.textContent = clock(Math.max(0, rem));
    if (rem <= 0) return 'break-over';
  }
  return null;
}

/** A short two-note chime, no audio file needed. */
export function chime() {
  try {
    const ctx = new AudioContext();
    [660, 880].forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = freq;
      o.type = 'sine';
      const t0 = ctx.currentTime + i * 0.22;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.18, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6);
      o.connect(g).connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.65);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch { /* no audio: fine */ }
}

export { duration };
