// Timetable sources: iCal URLs (ADE export link, personal calendars...) and an
// optional uploaded .ics file. Fetched server-side, so there is no CORS issue.

import fs from 'node:fs';
import { parseICS } from './ics.js';
import { CACHE_FILE, UPLOAD_FILE, readJSON, writeJSON } from './store.js';
import { normalize } from './vault.js';

let cache = readJSON(CACHE_FILE, { fetchedAt: null, sources: [], events: [] });

export function getTimetable() {
  const uploaded = fs.existsSync(UPLOAD_FILE) ? parseICS(fs.readFileSync(UPLOAD_FILE, 'utf8')) : [];
  const seen = new Set();
  const events = [];
  for (const ev of [...cache.events, ...uploaded.map((e) => ({ ...e, source: 'upload' }))]) {
    const key = `${ev.uid}|${ev.start}`;
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(ev);
  }
  events.sort((a, b) => a.start - b.start);
  return { fetchedAt: cache.fetchedAt, sources: cache.sources, uploaded: uploaded.length > 0, events };
}

export async function refreshTimetable(urls) {
  const sources = [];
  const events = [];
  for (const [i, url] of urls.entries()) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'cadence-study-planner', Accept: 'text/calendar, */*' },
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text.includes('BEGIN:VCALENDAR')) throw new Error('The link did not return an iCal calendar');
      const evs = parseICS(text);
      events.push(...evs.map((e) => ({ ...e, source: `url${i}` })));
      sources.push({ url, ok: true, count: evs.length, error: null });
    } catch (err) {
      // keep the last good copy of this source
      const old = cache.events.filter((e) => e.source === `url${i}`);
      events.push(...old);
      sources.push({ url, ok: false, count: old.length, error: err.name === 'TimeoutError' ? 'Timed out' : err.message });
    }
  }
  cache = { fetchedAt: Date.now(), sources, events };
  writeJSON(CACHE_FILE, cache);
  return getTimetable();
}

export function saveUpload(text) {
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('This is not an .ics calendar file');
  const count = parseICS(text).length;
  fs.writeFileSync(UPLOAD_FILE, text);
  return count;
}

export function removeUpload() {
  if (fs.existsSync(UPLOAD_FILE)) fs.unlinkSync(UPLOAD_FILE);
}

// Lowercase, no accents, punctuation as spaces: "Théorie de l'information" ~ "theorie de l information".
const flat = (s) => ` ${normalize(s).replace(/[^a-z0-9]+/g, ' ').trim()} `;

function keywordRegex(k) {
  const esc = flat(k).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(` ${esc} `);
}

/** Attach a subject key to each class using the subjects' keywords. */
export function matchSubjects(events, subjects) {
  const rules = Object.entries(subjects).flatMap(([key, s]) =>
    (s.keywords || []).filter((k) => k && k.trim().length >= 2).map((k) => ({ key, re: keywordRegex(k), len: k.length })));
  rules.sort((a, b) => b.len - a.len);
  return events.map((ev) => {
    const title = flat(ev.title);
    const desc = flat(ev.description);
    const rule = rules.find((r) => r.re.test(title)) || rules.find((r) => r.re.test(desc));
    return { ...ev, subject: rule ? rule.key : null };
  });
}
