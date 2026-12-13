// Minimal iCalendar (RFC 5545) parser: enough for ADE / university exports and
// most personal calendars. Handles line folding, escaping, TZID, all-day events,
// and simple DAILY/WEEKLY recurrence rules with EXDATE.

const DAY = 86400000;

function unfold(text) {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

function unescapeText(v) {
  return v
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function parseLine(line) {
  // NAME;PARAM=VALUE;PARAM="quoted:value":VALUE
  let i = 0;
  let inQuotes = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (c === ':' && !inQuotes) break;
  }
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const [name, ...rawParams] = head.split(';');
  const params = {};
  for (const p of rawParams) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value };
}

// Offset (ms) of a time zone at a given UTC instant, using Intl.
function tzOffset(utcMs, timeZone) {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const parts = Object.fromEntries(dtf.formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]));
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return asUtc - utcMs;
  } catch {
    return null;
  }
}

function zonedToUtc(y, mo, d, h, mi, s, timeZone) {
  const guess = Date.UTC(y, mo, d, h, mi, s);
  const off1 = tzOffset(guess, timeZone);
  if (off1 === null) return new Date(y, mo, d, h, mi, s).getTime(); // unknown zone: floating
  const off2 = tzOffset(guess - off1, timeZone);
  return guess - (off2 ?? off1);
}

export function parseDate(value, params = {}) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h === undefined || params.VALUE === 'DATE') {
    return { ms: new Date(+y, +mo - 1, +d).getTime(), allDay: true };
  }
  const args = [+y, +mo - 1, +d, +h, +mi, +(s || 0)];
  if (z) return { ms: Date.UTC(...args), allDay: false };
  if (params.TZID) return { ms: zonedToUtc(...args, params.TZID), allDay: false };
  return { ms: new Date(...args).getTime(), allDay: false };
}

function parseRRule(value) {
  const rule = {};
  for (const part of value.split(';')) {
    const [k, v] = part.split('=');
    if (k && v) rule[k.toUpperCase()] = v;
  }
  return rule;
}

const BYDAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function expand(ev, rule, exdates, windowStart, windowEnd) {
  const out = [];
  const duration = ev.end - ev.start;
  const freq = rule.FREQ;
  if (freq !== 'DAILY' && freq !== 'WEEKLY') return [ev];
  const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10));
  const count = rule.COUNT ? parseInt(rule.COUNT, 10) : Infinity;
  const until = rule.UNTIL ? parseDate(rule.UNTIL)?.ms ?? Infinity : Infinity;
  const days = rule.BYDAY ? rule.BYDAY.split(',').map((d) => BYDAY[d.slice(-2)]).filter((d) => d !== undefined) : null;
  const first = new Date(ev.start);
  let emitted = 0;
  // Walk day by day (local time) to stay correct across DST changes.
  for (let i = 0; i < 3660 && emitted < count; i++) {
    const cur = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i,
      first.getHours(), first.getMinutes(), first.getSeconds());
    const ms = cur.getTime();
    if (ms > until || ms > windowEnd) break;
    let match;
    if (freq === 'DAILY') {
      match = i % interval === 0;
    } else {
      const week = Math.floor(i / 7);
      const wd = cur.getDay();
      match = week % interval === 0 && (days ? days.includes(wd) : wd === first.getDay());
    }
    if (!match) continue;
    emitted++;
    if (exdates.has(ms)) continue;
    if (ms + duration < windowStart) continue;
    out.push({ ...ev, uid: `${ev.uid}#${ms}`, start: ms, end: ms + duration });
  }
  return out;
}

function cleanDescription(desc) {
  return desc
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^\(?export[ée]+ le/i.test(l) && !/^\(?updated/i.test(l))
    .join('\n');
}

/**
 * Parse an .ics document into a flat list of events (recurrences expanded).
 * @returns {{uid:string,title:string,start:number,end:number,allDay:boolean,location:string,description:string}[]}
 */
export function parseICS(text, { windowStart = Date.now() - 120 * DAY, windowEnd = Date.now() + 400 * DAY } = {}) {
  const lines = unfold(text).split('\n');
  const events = [];
  let cur = null;
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const { name, params, value } = parseLine(raw);
    if (name === 'BEGIN' && value.toUpperCase() === 'VEVENT') {
      cur = { props: {}, exdates: [] };
    } else if (name === 'END' && value.toUpperCase() === 'VEVENT') {
      if (cur) events.push(...finishEvent(cur, windowStart, windowEnd));
      cur = null;
    } else if (cur) {
      if (name === 'EXDATE') {
        for (const v of value.split(',')) {
          const d = parseDate(v, params);
          if (d) cur.exdates.push(d.ms);
        }
      } else {
        cur.props[name] = { params, value };
      }
    }
  }
  return events.sort((a, b) => a.start - b.start);
}

function finishEvent(cur, windowStart, windowEnd) {
  const p = cur.props;
  if (!p.DTSTART) return [];
  if (p.STATUS && p.STATUS.value.toUpperCase() === 'CANCELLED') return [];
  const start = parseDate(p.DTSTART.value, p.DTSTART.params);
  if (!start) return [];
  let end = p.DTEND ? parseDate(p.DTEND.value, p.DTEND.params) : null;
  if (!end && p.DURATION) {
    const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(p.DURATION.value);
    if (m) end = { ms: start.ms + ((+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 60000 };
  }
  if (!end) end = { ms: start.ms + (start.allDay ? DAY : 3600000) };
  const ev = {
    uid: p.UID ? p.UID.value : `${start.ms}-${p.SUMMARY?.value ?? ''}`,
    title: unescapeText(p.SUMMARY?.value ?? '(untitled)').trim(),
    start: start.ms,
    end: end.ms,
    allDay: !!start.allDay,
    location: unescapeText(p.LOCATION?.value ?? '').trim(),
    description: cleanDescription(unescapeText(p.DESCRIPTION?.value ?? '')),
  };
  if (p.RRULE) return expand(ev, parseRRule(p.RRULE.value), new Set(cur.exdates), windowStart, windowEnd);
  if (ev.end < windowStart || ev.start > windowEnd) return [];
  return [ev];
}
