// Watch data: checking an import and merging it into the `health` rows. Pure, no DOM.
// Payload: {app:'fitapp-garmin', v:1, device, syncedAt, days:[{date, ...health row fields}]}

// [field, lowest, highest, whole number]
const NUMBERS = [
  ['sleepHours', 0.25, 20], ['hrv', 5, 300], ['restingHr', 25, 150], ['stress', 0, 100],
  ['steps', 0, 150000, true], ['distanceKm', 0, 300], ['activeKcal', 0, 10000], ['restingKcal', 300, 6000],
  ['intensityMinutes', 0, 1440], ['vo2max', 10, 100], ['floors', 0, 1000], ['respiration', 4, 60], ['spo2', 50, 100],
];
export const STAGES = ['awake', 'rem', 'light', 'deep'];
const MAX_DAYS = 4000;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const missing = (v) => v === null || v === undefined;
const time = (v) => (typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN);
const realDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && new Date(`${v}T00:00:00Z`).toJSON()?.startsWith(v) === true;

// The readable fields of one day. Anything out of range is left out and reported; unknown fields are ignored.
function readDay(day, note) {
  const out = {};
  const take = (target, key, value, lo, hi, whole, name = key) => {
    if (missing(value)) return;
    if (inRange(value, lo, hi)) target[key] = whole ? Math.round(value) : value;
    else note(`${name} looks wrong and was left out`);
  };
  for (const [key, lo, hi, whole] of NUMBERS) take(out, key, day[key], lo, hi, whole);

  if (!missing(day.stepsHourly)) {
    const list = day.stepsHourly;
    if (Array.isArray(list) && list.length === 24 && list.every((v) => missing(v) || inRange(v, 0, 40000))) {
      if (list.some((v) => !missing(v))) out.stepsHourly = list.map((v) => (missing(v) ? null : Math.round(v)));
    } else note('hourly steps look wrong and were left out');
  }

  if (isObject(day.sleep)) {
    const sleep = {};
    for (const stage of STAGES) take(sleep, stage, day.sleep[stage], 0, 1440, false, `sleep ${stage}`);
    if (STAGES.reduce((n, s) => n + (sleep[s] || 0), 0) > 1440) {
      for (const stage of STAGES) delete sleep[stage];
      note('sleep adds up to more than a day and was left out');
    }
    if (Array.isArray(day.sleep.stages) && day.sleep.stages.length) {
      const list = day.sleep.stages.slice(0, 500).map((s) => ({ stage: s?.stage, start: time(s?.start), end: time(s?.end) }));
      const good = list.filter((s) => STAGES.includes(s.stage) && s.end > s.start && s.end - s.start <= 864e5).sort((a, b) => a.start - b.start);
      if (good.length === day.sleep.stages.length && good.at(-1).end - good[0].start <= 864e5) sleep.stages = good;
      else note('sleep stage times look wrong and were left out');
    }
    if (Object.keys(sleep).length) out.sleep = sleep;
  }
  // The total, when only the stages came. Time awake is not sleep.
  const s = out.sleep;
  if (out.sleepHours === undefined && s && ['rem', 'light', 'deep'].every((k) => s[k] !== undefined)) {
    const hours = Math.round(((s.rem + s.light + s.deep) / 60) * 100) / 100;
    if (inRange(hours, 0.25, 20)) out.sleepHours = hours;
  }

  if (isObject(day.bodyBattery)) {
    const b = {};
    take(b, 'low', day.bodyBattery.low, 0, 100, true, 'Body Battery low');
    take(b, 'high', day.bodyBattery.high, 0, 100, true, 'Body Battery high');
    if (b.low > b.high) note('Body Battery low is above high and was left out');
    else if (Object.keys(b).length) out.bodyBattery = b;
  }
  return out;
}

// New values over old ones. `keepOld` is used when the import is older than the saved row: it only fills gaps.
function combine(old, next, keepOld) {
  if (missing(next)) return old;
  if (missing(old)) return next;
  return keepOld ? old : next;
}
function mergeRow(old, fields, keepOld) {
  const out = { ...old };
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'sleep' || key === 'bodyBattery') {
      const part = { ...out[key] };
      for (const [k, v] of Object.entries(value)) part[k] = combine(part[k], v, keepOld);
      out[key] = part;
    } else if (key === 'stepsHourly' && out[key]) {
      out[key] = value.map((v, i) => combine(out[key][i], v, keepOld) ?? null);
    } else out[key] = combine(out[key], value, keepOld);
  }
  return out;
}

// Returns {rows, accepted, skipped, problems, fields, syncedAt, device}. `rows` are only the health rows
// that need writing, so running the same import again, or again after it was cut off, is safe.
export function mergeDays(existing, payload, { now = Date.now() } = {}) {
  const result = { rows: [], accepted: 0, skipped: 0, problems: [], fields: [], syncedAt: null, device: '' };
  const fail = (text) => ({ ...result, problems: [text] });
  if (!isObject(payload) || payload.app !== 'fitapp-garmin') return fail('This is not FitApp watch data.');
  if (payload.v !== 1) return fail('This watch data is a version this app cannot read.');
  const at = time(payload.syncedAt);
  if (!inRange(at, Date.parse('2015-01-01'), now + 864e5)) return fail('The sync time is missing or wrong.');
  if (!Array.isArray(payload.days) || !payload.days.length) return fail('There are no days in this watch data.');
  if (payload.days.length > MAX_DAYS) return fail('This file is too large.');

  const latest = new Date(now + 2 * 864e5).toISOString().slice(0, 10);
  const note = (text) => { if (result.problems.length < 20 && !result.problems.includes(text)) result.problems.push(text); };
  const saved = new Map(existing.map((r) => [r.date, r]));
  const merged = new Map();
  const fields = new Set();

  for (const day of payload.days) {
    const date = day?.date;
    if (!isObject(day) || !realDate(date) || date < '2015-01-01' || date > latest) {
      result.skipped++;
      note('a day with a missing or wrong date was skipped');
      continue;
    }
    const values = readDay(day, (text) => note(`${date}: ${text}`));
    if (!Object.keys(values).length) {
      result.skipped++;
      note(`${date}: nothing readable`);
      continue;
    }
    for (const key of Object.keys(values)) fields.add(key);
    const old = merged.get(date) || saved.get(date);
    const oldAt = old?.syncedAt ? time(old.syncedAt) : 0;
    const base = old || { id: date, date, source: 'garmin', sleepHours: null, hrv: null, restingHr: null, stress: null };
    const row = mergeRow(base, values, oldAt > at);
    merged.set(date, { ...row, id: date, date, source: 'garmin', syncedAt: new Date(Math.max(at, oldAt)).toISOString() });
  }

  result.accepted = merged.size;
  result.rows = [...merged.values()].filter((r) => JSON.stringify(r) !== JSON.stringify(saved.get(r.date)));
  result.fields = [...fields];
  result.syncedAt = new Date(at).toISOString();
  result.device = typeof payload.device === 'string' ? payload.device.trim().slice(0, 40) : '';
  return result;
}

// The newest real sync, from the saved rows or the last import. null = never imported.
export function lastSync(rows, info) {
  const times = [info?.syncedAt, ...rows.map((r) => r.syncedAt)].map((v) => (v ? time(v) : NaN)).filter(Number.isFinite);
  return times.length ? Math.max(...times) : null;
}
