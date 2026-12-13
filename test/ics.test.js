import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseICS, parseDate } from '../src/ics.js';

const wrap = (body) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}\r\nEND:VCALENDAR\r\n`;
const win = { windowStart: Date.UTC(2026, 0, 1), windowEnd: Date.UTC(2027, 11, 31) };

test('parses an ADE-style event (UTC, escaped text, folded lines)', () => {
  const ics = wrap([
    'BEGIN:VEVENT',
    'DTSTART:20261214T080000Z',
    'DTEND:20261214T100000Z',
    'SUMMARY:Algorithmique et structures de données - TD',
    'LOCATION:Luminy TPR2 - 104',
    'DESCRIPTION:\\n\\nGroupe 1\\nM. Dupont\\n(Exporté le:13/12/2026 10:2',
    ' 0)\\n',
    'UID:ADE60abc',
    'END:VEVENT',
  ].join('\r\n'));
  const [ev] = parseICS(ics, win);
  assert.equal(ev.title, 'Algorithmique et structures de données - TD');
  assert.equal(ev.start, Date.UTC(2026, 11, 14, 8));
  assert.equal(ev.end, Date.UTC(2026, 11, 14, 10));
  assert.equal(ev.location, 'Luminy TPR2 - 104');
  assert.equal(ev.description, 'Groupe 1\nM. Dupont');
});

test('handles TZID times and all-day events', () => {
  const t = parseDate('20260715T090000', { TZID: 'Europe/Paris' });
  assert.equal(t.ms, Date.UTC(2026, 6, 15, 7)); // summer time: UTC+2
  const w = parseDate('20260115T090000', { TZID: 'Europe/Paris' });
  assert.equal(w.ms, Date.UTC(2026, 0, 15, 8)); // winter time: UTC+1
  assert.equal(parseDate('20261225', { VALUE: 'DATE' }).allDay, true);
});

test('expands weekly recurrences and honours EXDATE', () => {
  const ics = wrap([
    'BEGIN:VEVENT',
    'UID:r1',
    'DTSTART:20260105T080000Z',
    'DTEND:20260105T090000Z',
    'RRULE:FREQ=WEEKLY;COUNT=4;BYDAY=MO',
    'EXDATE:20260112T080000Z',
    'SUMMARY:Sport',
    'END:VEVENT',
  ].join('\r\n'));
  const evs = parseICS(ics, win);
  assert.equal(evs.length, 3);
  assert.deepEqual(evs.map((e) => new Date(e.start).getUTCDate()), [5, 19, 26]);
});

test('skips cancelled events', () => {
  const ics = wrap('BEGIN:VEVENT\r\nUID:c\r\nDTSTART:20261214T080000Z\r\nDTEND:20261214T090000Z\r\nSTATUS:CANCELLED\r\nSUMMARY:x\r\nEND:VEVENT');
  assert.equal(parseICS(ics, win).length, 0);
});
