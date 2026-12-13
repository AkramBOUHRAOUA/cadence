// The scheduling engine.
//
// Every run:
//   1. past sessions that were never marked done become "missed";
//   2. future sessions that are not pinned are thrown away;
//   3. the free time of the next N days is computed (classes, lunch, busy
//      blocks and kept sessions are subtracted);
//   4. the free slots are filled greedily, earliest first, with the best
//      candidate at that moment: learning the next chapters of a subject,
//      spaced reviews of learnt chapters, or exam preparation.
//
// The run is deterministic: with the same inputs it gives the same plan, so
// the plan only moves when something actually changed (a missed session, a
// ticked checklist item, a new class, an exam...).

const MIN = 60000;
const DAY = 86400000;

export const REVIEW_INTERVALS = [1, 3, 7, 14, 30]; // days after the previous session
export const EXAM_PREP_DAYS = 7;

export function startOfDay(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function addDays(ms, n) {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

export function atTime(dayMs, hhmm) {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  const d = new Date(dayMs);
  d.setHours(h || 0, m || 0, 0, 0);
  return d.getTime();
}

const ceilTo = (ms, minutes) => Math.ceil(ms / (minutes * MIN)) * minutes * MIN;

export function subtract(intervals, blocks) {
  let out = intervals;
  for (const [bs, be] of blocks) {
    if (!(be > bs)) continue;
    const next = [];
    for (const [s, e] of out) {
      if (be <= s || bs >= e) { next.push([s, e]); continue; }
      if (bs > s) next.push([s, bs]);
      if (be < e) next.push([be, e]);
    }
    out = next;
  }
  return out;
}

/** Turn overdue planned sessions into missed ones. Returns how many changed. */
export function markMissed(sessions, now) {
  let n = 0;
  for (const s of sessions) {
    if (s.status === 'planned' && s.end <= now) {
      s.status = 'missed';
      n++;
    }
  }
  return n;
}

/** Per-unit history derived from sessions (the single source of truth). */
export function progressFromSessions(sessions) {
  const p = {};
  const sorted = [...sessions].sort((a, b) => a.start - b.start);
  for (const s of sorted) {
    if (!s.unitId) continue;
    const u = (p[s.unitId] ??= { learnDone: 0, reviewDone: 0, lastDone: null, missedStreak: 0, missedTotal: 0, keptLearn: 0, keptReview: 0 });
    if (s.status === 'done') {
      if (s.kind === 'learn') u.learnDone++;
      else if (s.kind === 'review') u.reviewDone++;
      u.lastDone = Math.max(u.lastDone ?? 0, s.end);
      u.missedStreak = 0;
    } else if (s.status === 'missed' || s.status === 'skipped') {
      u.missedStreak++;
      u.missedTotal++;
    } else if (s.status === 'planned') {
      if (s.kind === 'learn') u.keptLearn++;
      else if (s.kind === 'review') u.keptReview++;
    }
  }
  return p;
}

function remainingLearn(unit, prog) {
  if (unit.mastery === 1) return 0;
  const done = prog.learnDone || 0;
  let rem = Math.max(0, unit.learnTotal - done);
  // Studied enough but the checklist is not complete yet: one more pass,
  // at most twice, so an unticked checklist never loops forever.
  if (rem === 0 && unit.mastery !== null && done < unit.learnTotal + 2) rem = 1;
  return rem;
}

/** What the UI shows for each chapter. */
export function describeUnits(units, sessions, now) {
  const prog = progressFromSessions(sessions);
  const next = {};
  for (const s of sessions) {
    if (s.unitId && s.status === 'planned' && s.end > now && (!next[s.unitId] || s.start < next[s.unitId].start)) {
      next[s.unitId] = s;
    }
  }
  const out = {};
  for (const u of units) {
    const p = prog[u.id] || {};
    const rem = remainingLearn(u, p);
    let state;
    if (u.mastery === 1) state = 'mastered';
    else if (!p.learnDone && !u.checked) state = 'new';
    else if (rem > 0) state = 'learning';
    else state = 'reviewing';
    out[u.id] = {
      state,
      learnDone: p.learnDone || 0,
      reviewDone: p.reviewDone || 0,
      lastDone: p.lastDone ?? null,
      missed: p.missedStreak || 0,
      nextSession: next[u.id] ? { id: next[u.id].id, start: next[u.id].start, kind: next[u.id].kind } : null,
    };
  }
  return out;
}

/**
 * Re-plan.
 * @param {object} input
 * @param {number} input.now
 * @param {object} input.settings
 * @param {Record<string,{difficulty:number,enabled:boolean}>} input.subjects
 * @param {{id:string,subject:string,title:string,date:number}[]} input.exams
 * @param {object[]} input.busy  weekly {kind:'weekly',weekday,start,end} or once {kind:'once',start,end}
 * @param {object[]} input.sessions
 * @param {object[]} input.units
 * @param {{start:number,end:number,subject:string|null,allDay:boolean}[]} input.classes
 * @returns {{sessions: object[], missed: number}}
 */
export function plan({ now, settings, subjects, exams, busy, sessions, units, classes }) {
  const S = settings;
  const missed = markMissed(sessions, now);

  // Keep history, pinned sessions and the one in progress; drop the rest.
  const kept = [];
  const reuse = new Map();
  for (const s of sessions) {
    if (s.status !== 'planned' || s.pinned || s.start < now) kept.push(s);
    else reuse.set(`${s.kind}|${s.unitId ?? s.examId}|${s.start}`, s.id);
  }

  const prog = progressFromSessions(kept);
  const enabled = (key) => subjects[key] && subjects[key].enabled !== false;

  // ---- candidates -------------------------------------------------------
  const sims = [];
  for (const u of units) {
    if (!enabled(u.subject)) continue;
    const p = prog[u.id] || {};
    let rem = Math.max(0, remainingLearn(u, p) - (p.keptLearn || 0));
    const learnedAt = rem === 0 ? (p.lastDone ?? (u.mastery === 1 ? Math.min(u.mtime || now, now) : now)) : null;
    sims.push({
      unit: u,
      subject: u.subject,
      remaining: rem,
      planned: 0,
      stage: (p.reviewDone || 0) + (p.keptReview || 0),
      lastAt: p.lastDone ?? learnedAt,
      learnedAt,
      missed: Math.min(p.missedStreak || 0, 3),
      // an extra pass on a studied-but-unticked chapter waits until the next day
      notBefore: (p.learnDone || 0) >= u.learnTotal && p.lastDone ? p.lastDone + 18 * 3600000 : 0,
    });
  }

  const examsBySubject = {};
  for (const e of exams) {
    if (!enabled(e.subject) || !(e.date > now)) continue;
    (examsBySubject[e.subject] ??= []).push(e);
  }
  for (const list of Object.values(examsBySubject)) list.sort((a, b) => a.date - b.date);
  const nextExam = (subject, t) => (examsBySubject[subject] || []).find((e) => e.date > t) || null;
  const examSims = Object.values(examsBySubject).flat().map((e) => ({ exam: e, subject: e.subject, perDay: {}, count: 0 }));

  const classEnds = {};
  for (const c of classes) if (c.subject && !c.allDay) (classEnds[c.subject] ??= []).push(c.end);

  const lastSubjectAt = {};
  for (const s of kept) if (s.status === 'done') lastSubjectAt[s.subject] = Math.max(lastSubjectAt[s.subject] ?? 0, s.end);

  const learnMin = S.sessionMinutes;
  const reviewMin = S.reviewMinutes;
  const minDur = Math.min(learnMin, reviewMin);

  function score(subject, t, day) {
    const subj = subjects[subject] || {};
    const diff = Math.min(5, Math.max(1, subj.difficulty ?? 3));
    let s = 0.6 + diff * 0.2;
    const ex = nextExam(subject, t);
    if (ex) s *= 1 + 8 / (Math.max(0, (ex.date - t) / DAY) + 1);
    const since = lastSubjectAt[subject] ? (t - lastSubjectAt[subject]) / DAY : 10;
    s *= 1 + Math.min(10, Math.max(0, since)) * 0.04;
    if ((classEnds[subject] || []).some((end) => end <= t && t - end < 2 * DAY)) s *= 1.25;
    if (day.lastSubject === subject) s *= 0.55;
    return { s, ex };
  }

  function subjectCap(subject, t) {
    const ex = nextExam(subject, t);
    return (S.maxPerSubjectPerDay || 2) + (ex && ex.date - t < 3 * DAY ? 1 : 0);
  }

  function pick(t, room, day) {
    let best = null;
    const consider = (cand, value) => {
      if (value > 0 && (!best || value > best.value)) best = { ...cand, value };
    };
    // learning: the first two unfinished chapters of each subject, in order
    const rank = {};
    const ordered = sims.filter((x) => x.remaining > 0).sort((a, b) => a.subject.localeCompare(b.subject) || a.unit.order - b.unit.order || a.unit.name.localeCompare(b.unit.name));
    for (const x of ordered) {
      const r = (rank[x.subject] = (rank[x.subject] ?? -1) + 1);
      const ex = nextExam(x.subject, t);
      const examSoon = ex && ex.date - t < EXAM_PREP_DAYS * DAY;
      if (r > (examSoon ? 3 : 1) || room < learnMin * MIN) continue;
      if (ex && t + learnMin * MIN > ex.date) continue;
      if (t < x.notBefore) continue;
      if ((day.count[x.subject] || 0) >= subjectCap(x.subject, t)) continue;
      const { s } = score(x.subject, t, day);
      let v = s * (r === 0 ? 1 : examSoon ? 0.8 : 0.55) * (1 + 0.35 * x.missed);
      if (day.lastUnit === x.unit.id) v *= 0.4;
      consider({ kind: 'learn', sim: x, dur: learnMin }, v);
    }
    // spaced reviews that are due
    if (room >= reviewMin * MIN) {
      for (const x of sims) {
        if (x.remaining > 0 || x.lastAt === null || x.stage >= REVIEW_INTERVALS.length) continue;
        const due = x.lastAt + REVIEW_INTERVALS[x.stage] * DAY;
        if (due > t + 30 * MIN) continue;
        if ((day.count[x.subject] || 0) >= subjectCap(x.subject, t)) continue;
        if (day.lastUnit === x.unit.id) continue;
        const { s } = score(x.subject, t, day);
        const overdue = Math.min(7, Math.max(0, (t - due) / DAY));
        consider({ kind: 'review', sim: x, dur: reviewMin }, s * (0.9 + overdue * 0.08) * (1 + 0.35 * x.missed));
      }
    }
    // exam preparation in the last days before an exam
    if (room >= learnMin * MIN) {
      for (const x of examSims) {
        const left = x.exam.date - t;
        if (left > EXAM_PREP_DAYS * DAY || t + learnMin * MIN > x.exam.date) continue;
        // Learning the missing chapters comes first; past papers once they are known.
        const unlearnt = sims.some((u) => u.subject === x.subject && u.remaining > 0);
        const perDay = x.perDay[day.key] || 0;
        if (perDay >= (left < 2 * DAY && !unlearnt ? 2 : 1)) continue;
        if ((day.count[x.subject] || 0) >= subjectCap(x.subject, t)) continue;
        const { s } = score(x.subject, t, day);
        consider({ kind: 'exam', sim: x, dur: learnMin }, s * (unlearnt ? 0.75 : left < 2 * DAY ? 2.1 : 1.3));
      }
    }
    return best;
  }

  // ---- free time ---------------------------------------------------------
  const created = [];
  const today = startOfDay(now);
  const horizon = Math.max(1, S.horizonDays || 14);
  const studyDays = S.studyDays || [1, 2, 3, 4, 5, 6];

  for (let d = 0; d < horizon; d++) {
    const day = addDays(today, d);
    const nextDay = addDays(today, d + 1);
    const wd = new Date(day).getDay();
    if (!studyDays.includes(wd)) continue;

    const blocks = [];
    if (d === 0) blocks.push([day, ceilTo(now + 15 * MIN, 5)]);
    if (S.lunchStart && S.lunchEnd) blocks.push([atTime(day, S.lunchStart), atTime(day, S.lunchEnd)]);
    const buffer = (S.bufferMinutes || 0) * MIN;
    let classDay = false;
    for (const c of classes) {
      if (c.allDay || c.end <= day || c.start >= nextDay) continue;
      classDay = true;
      blocks.push([c.start - buffer, c.end + buffer]);
    }
    // Busy blocks (work, sport…) get the same travel gap as classes; a long one
    // (2 h or more, like a work day) makes it a "class day" with the lower cap.
    for (const b of busy) {
      let range = null;
      if (b.kind === 'weekly' && Number(b.weekday) === wd) range = [atTime(day, b.start), atTime(day, b.end)];
      else if (b.kind === 'once' && b.end > day && b.start < nextDay) range = [b.start, b.end];
      if (!range) continue;
      blocks.push([range[0] - buffer, range[1] + buffer]);
      const inDay = Math.min(range[1], nextDay) - Math.max(range[0], day);
      if (inDay >= 2 * 3600000 && inDay < 20 * 3600000) classDay = true;
    }
    let usedToday = 0;
    for (const s of kept) {
      if (s.end <= day || s.start >= nextDay) continue;
      blocks.push([s.start, s.end + (S.breakMinutes || 0) * MIN]);
      if (s.status === 'done' || s.status === 'planned') usedToday += s.end - s.start;
    }

    const free = subtract([[atTime(day, S.dayStart), atTime(day, S.dayEnd)]], blocks)
      .filter(([s, e]) => e - s >= minDur * MIN)
      .sort((a, b) => a[0] - b[0]);
    const cap = (classDay ? S.maxMinutesClassDay : S.maxMinutesFreeDay) ?? 180;
    let budget = cap * MIN - usedToday;
    const dayCtx = { key: day, count: {}, lastSubject: null, lastUnit: null };

    for (const [fs, fe] of free) {
      let t = ceilTo(fs, 5);
      for (;;) {
        const room = Math.min(fe - t, budget);
        if (room < minDur * MIN) break;
        const choice = pick(t, room, dayCtx);
        if (!choice) break;
        const start = t;
        const end = t + choice.dur * MIN;
        const x = choice.sim;
        let session;
        if (choice.kind === 'exam') {
          x.perDay[day] = (x.perDay[day] || 0) + 1;
          x.count++;
          session = { kind: 'exam', unitId: null, examId: x.exam.id, subject: x.subject, title: `Exam prep · ${x.exam.title}` };
        } else if (choice.kind === 'learn') {
          const u = x.unit;
          const doneBefore = (prog[u.id]?.learnDone || 0) + (prog[u.id]?.keptLearn || 0);
          x.planned++;
          x.remaining--;
          const part = doneBefore + x.planned;
          const parts = Math.max(u.learnTotal, part);
          session = { kind: 'learn', unitId: u.id, examId: null, subject: u.subject, title: u.title, part, parts };
          if (x.remaining === 0) { x.learnedAt = end; x.lastAt = end; }
        } else {
          x.stage++;
          x.lastAt = end;
          session = { kind: 'review', unitId: x.unit.id, examId: null, subject: x.subject, title: x.unit.title, stage: x.stage };
        }
        const key = `${session.kind}|${session.unitId ?? session.examId}|${start}`;
        created.push({
          id: reuse.get(key) || Math.random().toString(36).slice(2, 10),
          ...session,
          start,
          end,
          status: 'planned',
          pinned: false,
        });
        lastSubjectAt[x.subject] = end;
        dayCtx.count[x.subject] = (dayCtx.count[x.subject] || 0) + 1;
        dayCtx.lastSubject = x.subject;
        dayCtx.lastUnit = session.unitId;
        budget -= end - start;
        t = ceilTo(end + (S.breakMinutes || 0) * MIN, 5);
      }
    }
  }

  return { sessions: [...kept, ...created].sort((a, b) => a.start - b.start), missed };
}

/** Week totals, streak and completion rate for the sidebar. */
export function computeStats(sessions, now) {
  const d = new Date(now);
  const monday = startOfDay(addDays(now, -((d.getDay() + 6) % 7)));
  const sunday = addDays(monday, 7);
  let weekDone = 0;
  let weekPlanned = 0;
  let recentDone = 0;
  let recentMissed = 0;
  const doneDays = new Set();
  for (const s of sessions) {
    const dur = (s.end - s.start) / MIN;
    if (s.start >= monday && s.start < sunday && s.status !== 'skipped') {
      weekPlanned += dur;
      if (s.status === 'done') weekDone += dur;
    }
    if (s.status === 'done') doneDays.add(startOfDay(s.start));
    if (s.end <= now && s.end > now - 14 * DAY) {
      if (s.status === 'done') recentDone++;
      else if (s.status === 'missed' || s.status === 'skipped') recentMissed++;
    }
  }
  let streak = 0;
  let day = startOfDay(now);
  if (!doneDays.has(day)) day = addDays(day, -1);
  while (doneDays.has(day)) { streak++; day = addDays(day, -1); }
  const total = recentDone + recentMissed;
  return {
    weekDoneMinutes: Math.round(weekDone),
    weekPlannedMinutes: Math.round(weekPlanned),
    streak,
    completion: total ? recentDone / total : null,
  };
}
