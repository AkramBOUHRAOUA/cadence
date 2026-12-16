import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, subtract, describeUnits, forecast } from '../src/planner.js';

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

test('flashcards due in a note get their own short session', () => {
  const day = new Date(2026, 11, 14).getTime();
  const cards = { due: Array.from({ length: 12 }, () => day + 2 * 86400000), newCount: 0 };
  const units = [unit('algo', 1, { cards }), unit('bdd', 1)];
  const { sessions } = plan({ ...base, settings: { ...settings, flashcardMinutes: 20 }, sessions: [], units });
  const c = sessions.filter((s) => s.kind === 'cards');
  assert.equal(c.length, 1, 'one session for the due cards');
  assert.ok(c[0].start >= day + 2 * 86400000, 'not before the cards are due');
  assert.equal(c[0].cards, 12);
  assert.equal(c[0].end - c[0].start, 20 * 60000);
  const off = plan({ ...base, settings: { ...settings, flashcards: false }, sessions: [], units }).sessions;
  assert.equal(off.filter((s) => s.kind === 'cards').length, 0);
});

test('study preferences: light day, preferred time, reviews in a row', () => {
  const units = [unit('algo', 1), unit('algo', 2), unit('bdd', 1), unit('bdd', 2)];
  const light = plan({ ...base, settings: { ...settings, lightDay: 2, lightDayMinutes: 60 }, sessions: [], units }).sessions;
  const tuesday = light.filter((s) => new Date(s.start).getDay() === 2 && new Date(s.start).getDate() === 15);
  assert.ok(tuesday.reduce((a, s) => a + (s.end - s.start), 0) <= 60 * 60000, 'light day cap');

  const evening = plan({ ...base, settings: { ...settings, preferredTime: 'evening', maxMinutesFreeDay: 110 }, sessions: [], units }).sessions;
  const monday = evening.filter((s) => new Date(s.start).getDate() === 14);
  assert.ok(monday.length && monday.every((s) => new Date(s.start).getHours() >= 18), 'evening first');

  const done = (u, i) => ({ id: `d${i}`, kind: 'learn', unitId: u.id, subject: u.subject, status: 'done', start: now - 3 * 86400000 + i * H, end: now - 3 * 86400000 + i * H + 50 * 60000 });
  const learnt = Array.from({ length: 6 }, (_, i) => unit(i % 2 ? 'algo' : 'bdd', i + 1, { learnTotal: 1 }));
  const history = learnt.map(done);
  const { sessions } = plan({ ...base, settings: { ...settings, maxReviewsInRow: 2 }, sessions: history, units: learnt });
  let row = 0;
  let day = null;
  for (const s of sessions.filter((x) => x.status === 'planned')) {
    if (new Date(s.start).getDate() !== day) { day = new Date(s.start).getDate(); row = 0; }
    row = s.kind === 'review' ? row + 1 : 0;
    assert.ok(row <= 2, 'at most 2 reviews in a row');
  }
});

test('forecast says when an exam cannot be covered and what would fix it', () => {
  const day = new Date(2026, 11, 14).getTime();
  const units = Array.from({ length: 8 }, (_, i) => unit('algo', i + 1, { learnTotal: 2 }));
  const exams = [{ id: 'e1', subject: 'algo', title: 'Algo exam', date: day + 4 * 86400000 + 9 * H }];
  const tight = { ...settings, maxMinutesFreeDay: 100, maxPerSubjectPerDay: 2 };
  const f = forecast({ ...base, settings: tight, exams, sessions: [], units });
  assert.equal(f.e1.required, 16);
  assert.equal(f.e1.status, 'behind');
  assert.ok(f.e1.missing > 0);
  const easy = forecast({ ...base, exams, sessions: [], units: units.slice(0, 2) });
  assert.equal(easy.e1.status, 'ok');
  assert.ok(easy.e1.readyBy < exams[0].date);
});

test('a subject with a lot left to learn before its exam is not crowded out by reviews', () => {
  const day = new Date(2026, 11, 14).getTime();
  const known = Array.from({ length: 6 }, (_, i) => unit('algo', i + 1, { learnTotal: 1 }));
  const history = known.map((u, i) => ({ id: `h${i}`, kind: 'learn', unitId: u.id, subject: 'algo', status: 'done', start: now - 2 * 86400000 + i * H, end: now - 2 * 86400000 + i * H + 50 * 60000 }));
  const todo = Array.from({ length: 6 }, (_, i) => unit('bdd', i + 1, { learnTotal: 2 }));
  const exams = [
    { id: 'a', subject: 'algo', title: 'Algo', date: day + 6 * 86400000 + 9 * H },
    { id: 'b', subject: 'bdd', title: 'BDD', date: day + 7 * 86400000 + 9 * H },
  ];
  const { sessions } = plan({ ...base, settings: { ...settings, maxMinutesFreeDay: 150 }, exams, sessions: history, units: [...known, ...todo] });
  const bddLearn = sessions.filter((s) => s.subject === 'bdd' && s.kind === 'learn' && s.end <= exams[1].date).length;
  assert.equal(bddLearn, 12, 'all 12 BDD learn sessions fit before its exam');
});
