import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, subtract, describeUnits } from '../src/planner.js';

const H = 3600000;
const settings = {
  dayStart: '08:00', dayEnd: '20:00', studyDays: [0, 1, 2, 3, 4, 5, 6], lunchStart: '12:00', lunchEnd: '13:00',
  sessionMinutes: 50, reviewMinutes: 25, breakMinutes: 10, bufferMinutes: 15,
  maxMinutesClassDay: 120, maxMinutesFreeDay: 240, maxPerSubjectPerDay: 2, horizonDays: 7,
};
const unit = (subject, order, extra = {}) => ({
  id: `${subject}/resumes/0${order}.md`, subject, name: `0${order}`, title: `${subject} ${order}`, order,
  learnTotal: 2, mastery: 0, checked: 0, total: 4, mtime: 0, ...extra,
});
const subjects = { algo: { difficulty: 3, enabled: true }, bdd: { difficulty: 3, enabled: true } };
// Monday 14 Dec 2026, 07:00 local
const now = new Date(2026, 11, 14, 7, 0).getTime();
const base = { now, settings, subjects, exams: [], busy: [], classes: [] };

test('subtract carves blocks out of intervals', () => {
  assert.deepEqual(subtract([[0, 10]], [[2, 4], [6, 12]]), [[0, 2], [4, 6]]);
});

test('never schedules over classes, lunch or busy blocks, and respects daily caps', () => {
  const day = new Date(2026, 11, 14).getTime();
  const classes = [{ start: day + 9 * H, end: day + 11 * H, subject: 'algo', allDay: false }];
  const busy = [{ kind: 'weekly', weekday: 1, start: '18:00', end: '20:00' }];
  const { sessions } = plan({ ...base, classes, busy, sessions: [], units: [unit('algo', 1), unit('algo', 2), unit('bdd', 1), unit('bdd', 2)] });
  assert.ok(sessions.length > 0);
  const lunch = [day + 12 * H, day + 13 * H];
  for (const s of sessions) {
    assert.ok(!(s.start < day + 11.25 * H && s.end > day + 8.75 * H) || s.start >= day + 24 * H, 'overlaps class + buffer');
    assert.ok(!(s.start < lunch[1] && s.end > lunch[0]), 'overlaps lunch');
    assert.ok(!(s.start < day + 20 * H && s.end > day + 18 * H), 'overlaps busy');
  }
  const monday = sessions.filter((s) => s.start < day + 24 * H);
  assert.ok(monday.reduce((a, s) => a + (s.end - s.start), 0) <= 120 * 60000, 'class-day cap');
});

test('a long busy block (work day) gets the class-day cap and a travel gap', () => {
  const day = new Date(2026, 11, 14).getTime();
  const busy = [{ kind: 'once', start: day + 8 * H, end: day + 18 * H }];
  const { sessions } = plan({ ...base, busy, sessions: [], units: [unit('algo', 1), unit('bdd', 1), unit('algo', 2)] });
  const monday = sessions.filter((s) => s.start < day + 24 * H);
  assert.ok(monday.every((s) => s.start >= day + 18.25 * H), 'after work + gap');
  assert.ok(monday.reduce((a, s) => a + (s.end - s.start), 0) <= 120 * 60000, 'class-day cap');
});

test('learns chapters in order and interleaves subjects', () => {
  const { sessions } = plan({ ...base, sessions: [], units: [unit('algo', 1), unit('algo', 2), unit('bdd', 1)] });
  const algo = sessions.filter((s) => s.subject === 'algo' && s.kind === 'learn');
  assert.equal(algo[0].unitId, 'algo/resumes/01.md');
  const first = sessions.slice(0, 2).map((s) => s.subject);
  assert.notEqual(first[0], first[1]);
});

test('a session not done in time is marked missed and re-planned later', () => {
  const units = [unit('algo', 1, { learnTotal: 1 })];
  const first = plan({ ...base, sessions: [], units }).sessions;
  const target = first.find((s) => s.kind === 'learn');
  const later = target.end + 5 * 60000;
  const second = plan({ ...base, now: later, sessions: first, units }).sessions;
  assert.equal(second.find((s) => s.id === target.id).status, 'missed');
  const again = second.find((s) => s.kind === 'learn' && s.status === 'planned');
  assert.ok(again && again.start > later, 'rescheduled after now');
});

test('done learning leads to spaced reviews; a ticked checklist means mastered', () => {
  const units = [unit('algo', 1, { learnTotal: 1, mastery: 1, checked: 4 })];
  const done = [{ id: 'd1', kind: 'learn', unitId: units[0].id, subject: 'algo', start: now - 30 * H, end: now - 29 * H, status: 'done' }];
  const { sessions } = plan({ ...base, sessions: done, units });
  const reviews = sessions.filter((s) => s.kind === 'review');
  assert.ok(reviews.length >= 2);
  assert.ok(reviews[1].start - reviews[0].start >= 2 * 24 * H, 'growing intervals');
  assert.equal(describeUnits(units, sessions, now)[units[0].id].state, 'mastered');
});

test('pinned sessions survive a re-plan; exam prep appears before an exam', () => {
  const units = [unit('algo', 1), unit('bdd', 1)];
  const exams = [{ id: 'e1', subject: 'bdd', title: 'Final', date: now + 4 * 24 * H }];
  const first = plan({ ...base, exams, sessions: [], units }).sessions;
  first[3].pinned = true;
  const pinnedId = first[3].id;
  const second = plan({ ...base, exams, sessions: first, units }).sessions;
  assert.ok(second.some((s) => s.id === pinnedId));
  assert.ok(second.some((s) => s.kind === 'exam' && s.subject === 'bdd' && s.end <= exams[0].date));
});

test('the plan is stable when nothing changes', () => {
  const units = [unit('algo', 1), unit('bdd', 1)];
  const a = plan({ ...base, sessions: [], units }).sessions;
  const b = plan({ ...base, sessions: a.map((s) => ({ ...s })), units }).sessions;
  assert.deepEqual(a.map((s) => [s.id, s.start, s.unitId]), b.map((s) => [s.id, s.start, s.unitId]));
});
