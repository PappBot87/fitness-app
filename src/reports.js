// Goal, week and month maths. Pure functions: `data` holds the store arrays, null means "not enough data yet".
import { addDays, daysBetween, todayIso, DAY_OFFSETS, DEFAULT_PROFILE } from './generator.js';
import { byId } from './exercises.js';
import { weightTrend } from './trends.js';
import { xpTotal } from './progression.js';
import { dailyTarget } from './nutrition.js';
import { shownWeight } from './units.js';
import { durationText } from './workout-math.js';
import { allSeries, personalBests, stalls, trainingSummary, goalState, GOAL_KINDS } from './performance.js';

const FAST = 0.01; // losing more than this share of body weight a week is too fast
const REALISTIC = 0.0075;

const rows = (data, store) => data[store] || [];
const kvValue = (data, key) => rows(data, 'kv').find((r) => r.key === key)?.value;
const profileOf = (data) => ({ ...DEFAULT_PROFILE, ...kvValue(data, 'profile') });
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const between = (list, from, to) => list.filter((r) => r.date >= from && r.date <= to);
const diff = (a, b) => (a === null || b === null ? null : a - b);

// ---------- goals ----------
function measure(body, field, target, setAt, today) {
  const logs = body.filter((r) => r[field] > 0 && r.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  if (!logs.length) return { target, start: null, now: null, percent: null, reached: false };
  const gap = (r) => Math.abs(daysBetween(setAt || logs[0].date, r.date));
  // On a tie the later log wins: it is the one made after the goal was set.
  const start = logs.reduce((best, r) => (gap(r) <= gap(best) ? r : best))[field];
  const now = logs.at(-1)[field];
  const reached = start > target ? now <= target : start < target ? now >= target : Math.abs(now - target) < 0.5;
  const percent = reached ? 100 : start === target ? 0 : Math.round(Math.min(100, Math.max(0, ((now - start) / (target - start)) * 100)));
  return { target, start, now, percent, reached };
}

export function goalProgress(goals, body, today) {
  if (!goals) return null;
  const daysLeft = goals.targetDate ? daysBetween(today, goals.targetDate) : null;
  const waist = goals.targetWaist ? measure(body, 'waist', goals.targetWaist, goals.setAt, today) : null;
  let weight = null;
  if (goals.targetWeight) {
    weight = measure(body, 'weight', goals.targetWeight, goals.setAt, today);
    const { perWeek } = weightTrend(body, today);
    const left = weight.now === null ? null : weight.target - weight.now;
    Object.assign(weight, { perWeek, status: 'nodata', date: null, fastTrend: false, tooFast: null });
    if (weight.reached) weight.status = 'reached';
    else if (perWeek !== null && left !== null) {
      if (Math.abs(perWeek) < 0.05) weight.status = 'flat';
      else if (Math.sign(perWeek) !== Math.sign(left)) weight.status = 'wrong';
      else {
        const days = Math.ceil((left / perWeek) * 7);
        weight.status = days > 730 ? 'far' : 'onpace';
        if (days <= 730) weight.date = addDays(today, days);
      }
    }
    if (perWeek !== null) weight.fastTrend = -perWeek > FAST * weight.now;
    if (!weight.reached && left < 0 && daysLeft > 0 && -left / (daysLeft / 7) > FAST * weight.now) {
      weight.tooFast = { suggest: Math.round(weight.now * (1 - REALISTIC * (daysLeft / 7))) };
    }
  }
  return { daysLeft, weight, waist };
}

// ---------- shared measures ----------
const doneIn = (data, from, to) => between(rows(data, 'sessions').filter((s) => s.status === 'done'), from, to);

// Best set of each exercise between two dates: heaviest, then most reps.
function bests(data, from, to) {
  const ids = new Set(doneIn(data, from, to).map((s) => s.id));
  const out = new Map();
  for (const s of rows(data, 'sets')) {
    const b = out.get(s.exId);
    if (ids.has(s.sessionId) && (!b || s.weight > b.weight || (s.weight === b.weight && s.reps > b.reps))) {
      out.set(s.exId, { weight: s.weight, reps: s.reps });
    }
  }
  return out;
}

function change(exId, base, now) {
  const e = byId[exId];
  const weight = now.weight - base.weight;
  const reps = weight ? 0 : now.reps - base.reps;
  const score = weight ? (weight / (base.weight || now.weight)) * 10 : reps / (base.reps || 1);
  return { exId, name: e?.name || exId, unit: e?.unit, from: base, to: now, weight, reps, score };
}

function measures(data, from, to, today) {
  const sessions = doneIn(data, from, to);
  const ids = new Set(sessions.map((s) => s.id));
  const weights = between(rows(data, 'body'), from, to).filter((r) => r.weight > 0);
  const days = {};
  // Today's food is unfinished, so it is left out of the averages.
  for (const f of between(rows(data, 'food'), from, to).filter((r) => r.date < today)) {
    days[f.date] ||= { kcal: 0, protein: 0 };
    days[f.date].kcal += f.kcal || 0;
    // A food without a protein number makes that day's protein unknown, never zero.
    days[f.date].protein = f.protein == null || days[f.date].protein === null ? null : days[f.date].protein + f.protein;
  }
  const food = Object.values(days);
  const daily = between(rows(data, 'daily'), from, to);
  return {
    workouts: sessions.length,
    sets: rows(data, 'sets').filter((s) => ids.has(s.sessionId)).length,
    cardio: between(rows(data, 'cardio'), from, to).reduce((sum, c) => sum + (c.minutes || 0), 0),
    weight: mean(weights.map((r) => r.weight)),
    weighIns: weights.length,
    foodDays: food.length,
    kcal: mean(food.map((d) => d.kcal)),
    protein: mean(food.map((d) => d.protein).filter((p) => p !== null)),
    proteins: food.map((d) => d.protein).filter((p) => p !== null),
    sleep: mean(daily.map((d) => d.sleep).filter(Boolean)),
    feel: mean(daily.map((d) => d.feel).filter(Boolean)),
  };
}

// ---------- week ----------
function goodThing(s) {
  if (s.planned && s.workouts >= s.planned) return 'You did every planned workout.';
  if (s.best) return `You got stronger at ${s.best.name}.`;
  if (s.workouts >= s.planned * 0.75 && s.workouts) return `You did ${s.workouts} of ${s.planned} workouts.`;
  if (s.cardio >= 60) return `You got ${s.cardio} minutes of cardio.`;
  if (s.foodDays >= 5) return `You logged food on ${s.foodDays} days.`;
  if (s.sleep >= 4) return 'You slept well.';
  if (s.workouts) return `You showed up ${s.workouts === 1 ? 'once' : `${s.workouts} times`}. That counts.`;
  return null;
}

function focusThing(s) {
  if (!s.workouts) return 'Start with one workout. Pick the day now.';
  if (s.fastDrop) return 'Your weight dropped fast. Make sure you eat enough.';
  if (s.workouts < s.planned * 0.75) return 'Fit in more of your planned workouts. Pick the days now.';
  if ((s.sleep !== null && s.sleep <= 2.5) || s.checkin?.energy <= 2) return 'Rest more. Try to get to bed earlier.';
  if (s.checkin?.stress >= 4) return 'It was a stressful week. Keep workouts simple and take easy walks.';
  if (s.cardio < 60) return 'Add a little cardio. Even 10 easy minutes helps.';
  if (s.checkin?.hunger >= 4) return 'Add protein and vegetables to help you feel full.';
  if (s.foodDays < 4) return 'Log your food on more days.';
  return 'Keep the same rhythm next week.';
}

export function weekSummary(data, plan, today) {
  const from = plan.startDate;
  const to = addDays(from, 6);
  const now = measures(data, from, to, today);
  const before = measures(data, addDays(from, -7), addDays(from, -1), today);
  const old = bests(data, '0000', addDays(from, -1));
  const gains = [...bests(data, from, to)]
    .filter(([id]) => old.has(id))
    .map(([id, b]) => change(id, old.get(id), b))
    .filter((c) => c.score > 0)
    .sort((a, b) => Boolean(b.weight) - Boolean(a.weight) || b.score - a.score);
  const s = {
    ...now,
    from,
    to,
    planned: plan.days.length,
    weightChange: diff(now.weight, before.weight),
    best: gains[0] || null,
    checkin: rows(data, 'reports').find((r) => r.id === `checkin-${from}`) || null,
  };
  s.fastDrop = now.weighIns >= 2 && before.weighIns >= 2 && -s.weightChange > FAST * now.weight;
  return { ...s, good: goodThing(s), focus: focusThing(s) };
}

// ---------- month ----------
export const monthEnd = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

export function monthsWithData(data, today) {
  const stores = ['body', 'food', 'cardio', 'daily', 'photos'].flatMap((s) => rows(data, s));
  const all = [...stores, ...rows(data, 'sessions').filter((s) => s.status === 'done')];
  return [...new Set(all.filter((r) => r.date <= today).map((r) => r.date.slice(0, 7)))].sort().reverse();
}

// Training weeks (counted from the first workout date) that start on or before `to`.
function trainingWeeks(data, to) {
  const profile = profileOf(data);
  const out = [];
  for (let from = profile.startDate; from && from <= to; from = addDays(from, 7)) {
    const plan = rows(data, 'plans').find((p) => p.startDate === from);
    out.push({ from, to: addDays(from, 6), days: plan ? plan.days.map((d) => d.date) : DAY_OFFSETS[profile.daysPerWeek].map((n) => addDays(from, n)) });
  }
  return out;
}

// Planned workout days in a stretch. Today only counts once you have trained.
export function plannedBetween(data, from, to, today) {
  const trainedToday = doneIn(data, from, to).some((s) => s.date === today);
  return trainingWeeks(data, to).flatMap((w) => w.days).filter((d) => d >= from && d <= to && (d < today || (d === today && trainedToday))).length;
}

// Weeks in a row with at least 75% of workouts done. A week still going only counts once it gets there.
function streak(data, weeks, asOf, today) {
  let count = 0;
  for (const w of weeks) {
    const running = w.to >= today;
    if (w.to > asOf && !(running && asOf === today)) continue;
    if (doneIn(data, w.from, w.to).length >= w.days.length * 0.75) count++;
    else if (!running) count = 0;
  }
  return count;
}

export function monthRecap(data, month, today) {
  const from = `${month}-01`;
  const end = monthEnd(month);
  const to = end < today ? end : today;
  const prevEnd = addDays(from, -1);
  const prevMonth = prevEnd.slice(0, 7);
  const now = measures(data, from, to, today);
  const before = measures(data, `${prevMonth}-01`, prevEnd, today);
  const hasBefore = monthsWithData(data, today).includes(prevMonth);

  const weeks = trainingWeeks(data, to);
  const sessions = doneIn(data, from, to);
  const planned = plannedBetween(data, from, to, today);
  const prior = bests(data, `${prevMonth}-01`, prevEnd);
  const lifts = [...bests(data, from, to)].map(([id, best]) => {
    if (prior.has(id)) return { ...change(id, prior.get(id), best), since: 'month' };
    // Nothing last month: compare with the first time this month.
    const firstDay = sessions.filter((s) => rows(data, 'sets').some((x) => x.sessionId === s.id && x.exId === id)).map((s) => s.date).sort()[0];
    return { ...change(id, bests(data, firstDay, firstDay).get(id), best), since: 'first' };
  }).sort((a, b) => b.score - a.score);

  const bars = (weeks.length ? weeks : Array.from({ length: 5 }, (_, i) => ({ from: addDays(from, i * 7), to: addDays(from, i * 7 + 6) })))
    .filter((w) => w.to >= from && w.from <= to)
    .map((w) => {
      const a = w.from > from ? w.from : from;
      const b = w.to < to ? w.to : to;
      const m = measures(data, a, b, today);
      return { from: a, workouts: m.workouts, cardio: m.cardio };
    });

  const photos = rows(data, 'photos').filter((p) => p.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
  const inMonth = photos.filter((p) => p.date >= from);
  const first = photos.filter((p) => p.date < from).at(-1) || inMonth[0];
  const last = inMonth.at(-1);

  return {
    month,
    soFar: month === today.slice(0, 7),
    ...now,
    before: hasBefore ? before : null,
    weightChange: diff(now.weight, before.weight),
    planned,
    consistency: planned ? Math.min(100, Math.round((now.workouts / planned) * 100)) : null,
    streak: streak(data, weeks, to, today),
    xp: xpTotal(sessions, rows(data, 'sets')),
    lifts,
    bars,
    photos: last && first !== last ? [first, last] : null,
    goal: goalProgress(kvValue(data, 'goals'), rows(data, 'body'), to),
  };
}

// ---------- reports ----------
export const REPORT_KINDS = { week: 'Weekly', month: 'Monthly', quarter: 'Quarterly', half: 'Six months', year: 'Annual', all: 'All time', custom: 'Custom' };

const dated = (data) => ['body', 'food', 'cardio', 'daily', 'health'].flatMap((s) => rows(data, s)).concat(rows(data, 'sessions').filter((s) => s.status === 'done'));

export function periodOf(kind, date, data = {}, today = date, custom = {}) {
  const year = date.slice(0, 4);
  const month = Number(date.slice(5, 7));
  const months = (first, count) => ({ kind, start: `${year}-${String(first).padStart(2, '0')}-01`, end: monthEnd(`${year}-${String(first + count - 1).padStart(2, '0')}`) });
  if (kind === 'month') return months(month, 1);
  if (kind === 'quarter') return months(month - ((month - 1) % 3), 3);
  if (kind === 'half') return months(month > 6 ? 7 : 1, 6);
  if (kind === 'year') return months(1, 12);
  if (kind === 'custom') return { kind, start: custom.from, end: custom.to };
  if (kind === 'all') return { kind, start: dated(data).map((r) => r.date).sort()[0] || today, end: today };
  // Weeks are your training weeks, counted from the first workout date. Monday before there is one.
  const anchor = profileOf(data).startDate || '2001-01-01';
  const start = addDays(anchor, Math.floor(daysBetween(anchor, date) / 7) * 7);
  return { kind: 'week', start, end: addDays(start, 6) };
}

// The period before (-1) or after (1). All time has neither.
export function shiftPeriod(p, dir, data = {}) {
  if (p.kind === 'all') return null;
  if (p.kind === 'custom') {
    const length = daysBetween(p.start, p.end) + 1;
    return { kind: 'custom', start: addDays(p.start, dir * length), end: addDays(p.end, dir * length) };
  }
  return periodOf(p.kind, dir < 0 ? addDays(p.start, -1) : addDays(p.end, 1), data);
}

export function periodsWithData(data, kind, today) {
  const found = new Map();
  for (const r of dated(data)) {
    if (r.date > today) continue;
    const p = periodOf(kind, r.date, data, today);
    found.set(p.start, p);
  }
  return [...found.values()].sort((a, b) => b.start.localeCompare(a.start));
}

// A short fingerprint of everything logged in the period, to notice later corrections.
export function logSignature(data, start, end) {
  const inside = (list) => between(list, start, end);
  const sessions = inside(rows(data, 'sessions').filter((s) => s.status === 'done'));
  const ids = new Set(sessions.map((s) => s.id));
  const all = [sessions, rows(data, 'sets').filter((s) => ids.has(s.sessionId)), ...['body', 'food', 'cardio', 'daily', 'health'].map((s) => inside(rows(data, s)))];
  const text = JSON.stringify(all.map((list) => list.map((r) => Object.keys(r).filter((k) => k !== 'photo' && k !== 'syncedAt').sort().map((k) => [k, r[k]]))
    .map((r) => JSON.stringify(r)).sort()));
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

const places = (v, n) => Number(v.toFixed(n));
const signedText = (v, n, unit) => `${v > 0 ? '+' : ''}${places(v, n).toLocaleString('en-US')}${unit}`;

// One line: [label, value or null, change from the period before or null].
function compare(label, now, old, { unit = '', digits = 0, show = null } = {}) {
  const value = now === null ? null : show ? show(now) : `${places(now, digits).toLocaleString('en-US')}${unit}`;
  const delta = now === null || old === null ? null : places(now - old, digits) === 0 ? 'Same' : signedText(now - old, digits, unit);
  return [label, value, delta];
}

function numbers(data, start, to, today) {
  const t = trainingSummary(data, byId, start, to);
  const health = between(rows(data, 'health'), start, to);
  const avg = (list, key) => mean(list.map((r) => r[key]).filter((v) => v > 0));
  const cardio = between(rows(data, 'cardio'), start, to);
  const m = measures(data, start, to, today);
  const logged = t.workouts + cardio.length;
  return {
    ...t, ...m,
    volume: t.volume,
    logged,
    cardioTimes: cardio.length,
    cardioMinutes: cardio.length ? t.cardio : null,
    distance: avg(cardio, 'distance') === null ? null : cardio.reduce((sum, c) => sum + (c.distance || 0), 0),
    cardioHr: avg(cardio, 'avgHr'),
    steps: avg(health.filter((r) => r.date < today), 'steps'),
    sleepHours: avg(health, 'sleepHours'),
    hrv: avg(health, 'hrv'),
    restingHr: avg(health, 'restingHr'),
    stress: avg(health, 'stress'),
  };
}

export function buildReport(data, period, today) {
  const { kind, start, end } = period;
  const to = end < today ? end : today;
  const profile = profileOf(data);
  const bodyUnit = profile.bodyUnit || 'lb';
  const lb = (v) => `${shownWeight(v, bodyUnit)} ${bodyUnit}`;
  const prev = shiftPeriod(period, -1, data);
  const now = numbers(data, start, to, today);
  // A period that is still going is compared with the same number of days, not with a whole one.
  const sameDay = prev && addDays(prev.start, daysBetween(start, to));
  const prevEnd = prev && end >= today && sameDay < prev.end ? sameDay : prev?.end;
  const old = prev ? numbers(data, prev.start, prevEnd, today) : null;
  const had = Boolean(prev) && dated(data).some((r) => r.date >= prev.start && r.date <= prevEnd);
  // Counts of nothing only mean something once the app was in use.
  const count = (o, key) => (!o || !had ? null : o[key]);
  const before = (key) => (had ? old[key] : null);
  const planned = plannedBetween(data, start, to, today);
  const timeLine = compare('Training time', now.ms, before('ms'), { show: durationText });
  if (timeLine[2] && timeLine[2] !== 'Same') timeLine[2] = signedText((now.ms - old.ms) / 60000, 0, ' min');
  const sections = [];
  const add = (title, lines, notes = []) => sections.push({ title, rows: lines, notes });

  add('Training', [
    end >= today ? ['Planned so far', String(planned), null] : ['Planned workouts', planned ? String(planned) : null, null],
    compare('Workouts done', now.workouts, count(old, 'workouts')),
    ['Consistency', planned ? `${Math.min(100, Math.round((now.workouts / planned) * 100))}%` : null, null],
    timeLine,
    compare('Sets', now.sets || null, had && old.sets ? old.sets : null),
    compare('Total volume', now.volume, before('volume'), { unit: ' lb' }),
    ...now.groups.map(([name, sets]) => [`${name} sets`, String(sets), null]),
  ]);
  if (kind === 'month' && now.workouts) {
    const recap = monthRecap(data, start.slice(0, 7), today);
    sections.at(-1).rows.push(['Good weeks in a row', String(recap.streak), null], ['XP earned', String(recap.xp), null]);
    sections.at(-1).notes.push('A good week has at least 3 of every 4 workouts done.');
  }

  const series = allSeries(rows(data, 'sessions'), rows(data, 'sets'), byId);
  const lifts = [];
  for (const [exId, list] of series) {
    const mine = list.filter((w) => w.date >= start && w.date <= to);
    if (!mine.length) continue;
    const unit = byId[exId].unit;
    const tag = { lb: ' lb', bw: ' reps', sec: ' s' }[unit];
    const top = Math.max(...mine.map((w) => w.value));
    const earlier = prev ? list.filter((w) => w.date >= prev.start && w.date <= prevEnd) : [];
    const base = earlier.length ? Math.max(...earlier.map((w) => w.value)) : mine.length > 1 ? mine[0].value : null;
    lifts.push([byId[exId].name, `${top}${tag}`, base === null ? null : top === base ? 'Same' : `${signedText(top - base, 1, tag)}${earlier.length ? '' : ' since first'}`]);
  }
  add('Strength, top sets', lifts.length ? lifts : [['Top sets', null, null]]);
  const records = personalBests(series, byId).filter((r) => r.date >= start && r.date <= to);
  add('Personal bests', records.length ? records.map((r) => [byId[r.exId].name, r.unit === 'lb' ? `${r.value} lb × ${r.reps}` : `${r.value} ${r.unit === 'sec' ? 's' : 'reps'}`, null]) : [['New bests', now.workouts ? 'None this period' : null, null]]);

  const slow = stalls(series, byId, to);
  const pain = new Set(between(rows(data, 'sessions'), start, to).flatMap((s) => Object.entries(s.pain || {}).filter(([, p]) => p.level >= 2).map(([id]) => id)));
  const attention = [
    ...slow.map((x) => [byId[x.exId].name, x.kind === 'down' ? 'Down in the last 2 workouts' : `No gain in ${x.workouts} workouts over ${x.days} days`, null]),
    ...[...pain].filter((id) => byId[id]).map((id) => [byId[id].name, 'You reported discomfort', null]),
  ];
  add('Needs attention', attention.length ? attention : [['Exercises', now.workouts ? 'Nothing stands out' : null, null]]);

  const miles = profile.speedUnit === 'mph';
  const far = (mi) => (mi === null || miles ? mi : mi * 1.609344);
  add('Cardio', [
    compare('Cardio minutes', now.cardioMinutes, had ? old.cardio : null, { unit: ' min' }),
    compare('Cardio sessions', now.cardioTimes || null, had ? old.cardioTimes : null),
    compare('Distance', far(now.distance), far(before('distance')), { unit: miles ? ' mi' : ' km', digits: 1 }),
    compare('Average heart rate', now.cardioHr, before('cardioHr'), { unit: ' bpm' }),
  ]);

  const body = rows(data, 'body').filter((r) => r.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const weekly = body.filter((r) => r.weight > 0 && r.date > addDays(to, -7)).map((r) => r.weight);
  const latest = (field, list) => list.filter((r) => r[field] > 0).at(-1)?.[field] ?? null;
  const tape = [['Waist', 'waist'], ['Chest', 'chest'], ['Arm', 'arm'], ['Thigh', 'thigh']].map(([label, field]) => {
    const inside = latest(field, body.filter((r) => r.date >= start));
    return inside === null ? null : compare(label, inside, latest(field, body.filter((r) => r.date < start)), { unit: ' in', digits: 1 });
  }).filter(Boolean);
  add('Body', [
    ['Average weight', now.weight === null ? null : lb(now.weight), now.weight === null || !had || old.weight === null ? null : `${now.weight - old.weight > 0 ? '+' : ''}${shownWeight(now.weight - old.weight, bodyUnit)} ${bodyUnit}`],
    ['7-day average at the end', weekly.length ? lb(mean(weekly)) : null, null],
    ...(tape.length ? tape : [['Waist', null, null]]),
  ]);

  const nutrition = kvValue(data, 'nutrition');
  const target = dailyTarget(nutrition, rows(data, 'body'), to);
  const hit = now.proteins.filter((p) => target.protein && p >= target.protein).length;
  add('Food', [
    ['Days with food logged', now.foodDays ? `${now.foodDays} of ${daysBetween(start, to) + 1}` : null, null],
    compare('Average calories', now.kcal, before('kcal')),
    compare('Average protein', now.protein, before('protein'), { unit: ' g' }),
    ['Protein target met', target.protein && now.proteins.length ? `${hit} of ${now.proteins.length} days` : null, null],
  ], target.protein && now.foodDays ? [`Measured against your current target of ${target.protein} g, on days where every food has a protein number.`] : []);

  add('Activity and recovery', [
    compare('Average daily steps', now.steps, before('steps')),
    compare('Average sleep', now.sleepHours, before('sleepHours'), { unit: ' h', digits: 1 }),
    compare('Sleep rating (1 to 5)', now.sleep, before('sleep'), { digits: 1 }),
    compare('Feel (1 to 5)', now.feel, before('feel'), { digits: 1 }),
    compare('Heart rate variability', now.hrv, before('hrv'), { unit: ' ms' }),
    compare('Resting heart rate', now.restingHr, before('restingHr'), { unit: ' bpm' }),
    compare('Stress', now.stress, before('stress')),
  ]);

  const goalLines = [];
  const main = goalProgress(kvValue(data, 'goals'), rows(data, 'body'), to);
  for (const [label, m] of [['Body weight goal', main?.weight], ['Waist goal', main?.waist]]) {
    if (m) goalLines.push([label, m.percent === null ? null : `${m.percent}% there`, null]);
  }
  if (main?.weight?.date && to === today) goalLines.push(['Weight goal date (estimate)', main.weight.date, null]);
  for (const g of rows(data, 'goalItems').filter((x) => !x.archived && (x.setAt || '') <= to)) {
    const state = goalState(g, data, byId, to);
    if (!state) continue;
    const name = `${GOAL_KINDS[g.kind].label}${g.exId ? `, ${byId[g.exId]?.name || g.exId}` : ''}`;
    goalLines.push([name, state.percent === null ? null : `${state.percent}% ${GOAL_KINDS[g.kind].habit ? 'of target' : 'there'}`, null]);
  }
  add('Goals', goalLines.length ? goalLines : [['Goals', 'None set', null]]);

  const changed = rows(data, 'changes').filter((c) => { const d = c.at && todayIso(new Date(c.at)); return d >= start && d <= to; });
  if (changed.length) add('Plan changes', changed.map((c) => [String(c.what || c.area || 'Change'), String(c.status || ''), null]));

  // What to do next, only for the newest weeks and months.
  if ((kind === 'week' || kind === 'month') && shiftPeriod(period, 1, data).end >= today) {
    const notes = slow.map((x) => (x.kind === 'down'
      ? `${byId[x.exId].name}: check sleep and food, or go a little lighter for a week.`
      : `${byId[x.exId].name}: aim for one more rep before adding weight, or swap it for a few weeks.`));
    if (now.logged) notes.push(focusThing({ ...now, planned, cardio: now.cardio, checkin: rows(data, 'reports').find((r) => r.id === `checkin-${start}`) }));
    const next = rows(data, 'plans').find((p) => p.startDate === addDays(end, 1));
    const objectives = [
      ['Workouts a week', String(next ? next.days.length : profile.daysPerWeek), null],
      ...(target.protein ? [['Protein a day', `${target.protein} g`, null]] : []),
    ];
    add('Next', objectives, notes.length ? [...notes, 'Suggestions only. Your plan does not change by itself.'] : []);
  }

  return { kind, start, end, soFar: end >= today, empty: !dated(data).some((r) => r.date >= start && r.date <= to), sections };
}

export function reportText(report, title) {
  const lines = [title, `${report.start} to ${report.end}${report.soFar ? ' (not over yet)' : ''}`, `Changes are against the ${report.soFar ? 'same days of the ' : ''}period before.`];
  for (const s of report.sections) {
    lines.push('', s.title.toUpperCase());
    for (const [label, value, delta] of s.rows) lines.push(`${label}: ${value ?? 'Not enough data yet'}${delta ? ` (${delta})` : ''}`);
    for (const n of s.notes) lines.push(`- ${n}`);
  }
  return `${lines.join('\n')}\n`;
}
