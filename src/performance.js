// Maths for the Progress screen, reports and goals. Pure functions, no DOM; null means "not enough data yet".
import { addDays, daysBetween } from './generator.js';
import { e1rm } from './progress-math.js';
import { elapsedMs, setVolume } from './workout-math.js';
import { weightTrend } from './trends.js';

export const RANGES = { week: ['Week', 7], month: ['Month', 30], '3m': ['3M', 91], '6m': ['6 months', 183], year: ['Year', 365], all: ['All time', null], custom: ['Custom dates', null] };

export function rangeBounds(range, today, custom = {}) {
  if (range === 'custom' && custom.from && custom.to) return { from: custom.from, to: custom.to };
  const days = RANGES[range]?.[1];
  return { from: days ? addDays(today, 1 - days) : '0000-01-01', to: today };
}

const lifting = (unit) => unit === 'lb' || unit === 'bw' || unit === 'sec';
const byTime = (a, b) => a.date.localeCompare(b.date) || a.at - b.at;
const doneSessions = (data) => (data.sessions || []).filter((s) => s.status === 'done');

// Per exercise, one entry per finished workout, oldest first.
// value is the top set: weight for lb moves (with its reps), most reps or seconds otherwise.
export function allSeries(sessions, sets, exercises) {
  const done = new Map(sessions.filter((s) => s.status === 'done').map((s) => [s.id, s]));
  const out = new Map();
  for (const set of sets) {
    const session = done.get(set.sessionId);
    const unit = exercises[set.exId]?.unit;
    if (!session || !lifting(unit) || !(set.reps > 0) || (unit === 'lb' && !(set.weight > 0))) continue;
    if (!out.has(set.exId)) out.set(set.exId, new Map());
    const workouts = out.get(set.exId);
    let w = workouts.get(session.id);
    if (!w) {
      w = { id: session.id, date: session.date, at: session.startedAt, lighter: Boolean(session.lighter), pain: session.pain?.[set.exId]?.level || 0, weight: 0, reps: 0, maxReps: 0, estimate: null };
      workouts.set(session.id, w);
    }
    const weight = unit === 'lb' ? set.weight : 0;
    if (weight > w.weight || (weight === w.weight && set.reps > w.reps)) { w.weight = weight; w.reps = set.reps; }
    w.maxReps = Math.max(w.maxReps, set.reps);
    const estimate = unit === 'lb' ? e1rm(set.weight, set.reps) : null;
    if (estimate !== null && !(w.estimate >= estimate)) w.estimate = estimate;
  }
  return new Map([...out].map(([exId, map]) => [exId, [...map.values()].sort(byTime).map((w) => ({ ...w, value: exercises[exId].unit === 'lb' ? w.weight : w.maxReps }))]));
}

// Exercises with finished sets, most recently done first.
export const recentLifts = (series) => [...series].sort((a, b) => byTime(b[1].at(-1), a[1].at(-1))).map(([exId]) => exId);

// Every time a finished workout beat everything before it. The first time is a starting point, not a best.
export function personalBests(series, exercises) {
  const out = [];
  for (const [exId, list] of series) {
    const unit = exercises[exId].unit;
    let value = null;
    let reps = 0;
    for (const w of list) {
      const better = value !== null && w.value > value;
      const moreReps = value !== null && unit === 'lb' && w.value === value && w.reps > reps;
      if (better || moreReps) out.push({ exId, unit, date: w.date, at: w.at, value: w.value, reps: w.reps, kind: better ? 'best' : 'reps' });
      if (value === null || w.value > value) { value = w.value; reps = w.reps; } else if (w.value === value) reps = Math.max(reps, w.reps);
    }
  }
  return out.sort(byTime).reverse();
}

// Plateau: 4 or more workouts over 3 weeks or more with no gain. Down: the last 2 workouts both 5% or
// more under your earlier best. Lighter days and moves that hurt are left out.
export function stalls(series, exercises, today) {
  const out = [];
  for (const [exId, all] of series) {
    const unit = exercises[exId].unit;
    const score = (w) => (unit === 'lb' ? w.estimate : w.value);
    const list = all.filter((w) => !w.lighter && w.pain < 2 && score(w) !== null && w.date <= today);
    if (list.length < 4 || daysBetween(list.at(-1).date, today) > 28) continue;
    const before = list.slice(0, -2);
    const peak = Math.max(...before.map(score));
    if (list.slice(-2).every((w) => score(w) <= peak * 0.95)) {
      out.push({ exId, kind: 'down', workouts: list.length, since: before.findLast((w) => score(w) === peak).date });
      continue;
    }
    let gain = 0;
    let best = score(list[0]);
    let heavy = list[0].weight;
    let reps = list[0].reps;
    list.forEach((w, i) => {
      if (!i) return;
      if (score(w) > best || w.weight > heavy || (unit === 'lb' && w.weight === heavy && w.reps > reps)) gain = i;
      best = Math.max(best, score(w));
      if (w.weight > heavy) { heavy = w.weight; reps = w.reps; } else if (w.weight === heavy) reps = Math.max(reps, w.reps);
    });
    const tail = list.slice(gain);
    const days = daysBetween(tail[0].date, tail.at(-1).date);
    if (tail.length >= 4 && days >= 21) out.push({ exId, kind: 'plateau', workouts: tail.length, days, since: tail[0].date });
  }
  return out;
}

const GROUPS = {
  Legs: ['squat-bench', 'db-squat', 'rear-lunge', 'step-up', 'leg-press'],
  'Glutes and hamstrings': ['db-deadlift', 'glute-bridge', 'leg-curl', 'seated-leg-curl'],
  Chest: ['flat-press', 'incline-press', 'push-up', 'chest-press'],
  Back: ['one-arm-row', 'lat-pulldown', 'cable-row'],
  Shoulders: ['rear-raise'],
  Arms: ['hammer-curl', 'db-curl', 'triceps-ext', 'kickback', 'cable-curl', 'rope-curl', 'pushdown'],
  Core: ['dead-bug', 'crunch', 'side-plank', 'cable-crunch'],
};
export const muscleGroup = (exId) => Object.keys(GROUPS).find((g) => GROUPS[g].includes(exId)) || 'Other';

export function trainingSummary(data, exercises, from, to) {
  const sessions = doneSessions(data).filter((s) => s.date >= from && s.date <= to);
  const ids = new Set(sessions.map((s) => s.id));
  const sets = (data.sets || []).filter((s) => ids.has(s.sessionId));
  const timed = sessions.filter((s) => s.startedAt && s.finishedAt);
  const groups = {};
  for (const s of sets) groups[muscleGroup(s.exId)] = (groups[muscleGroup(s.exId)] || 0) + 1;
  const volume = sets.reduce((sum, s) => sum + setVolume(s, exercises[s.exId]), 0);
  return {
    workouts: sessions.length,
    ms: timed.length ? timed.reduce((sum, s) => sum + elapsedMs(s, s.finishedAt), 0) : null,
    timed: timed.length,
    sets: sets.length,
    volume: volume ? Math.round(volume) : null,
    cardio: (data.cardio || []).filter((c) => c.date >= from && c.date <= to).reduce((sum, c) => sum + (c.minutes || 0), 0),
    groups: Object.entries(groups).sort((a, b) => b[1] - a[1]),
  };
}

// ---------- goals ----------
// habit: a level to keep reaching (at least this much), averaged or counted over 7 days.
export const GOAL_KINDS = {
  weight: { label: 'Body weight', unit: 'lb', min: 50, max: 700 },
  lift: { label: 'Exercise weight', unit: 'lb', min: 1, max: 1000, exercise: true },
  reps: { label: 'Exercise reps', unit: 'reps', min: 1, max: 1000, exercise: true },
  workouts: { label: 'Workouts per week', unit: 'a week', min: 1, max: 7, habit: true },
  cardio: { label: 'Cardio minutes per week', unit: 'min a week', min: 1, max: 2000, habit: true },
  steps: { label: 'Daily steps', unit: 'steps a day', min: 500, max: 60000, habit: true },
  protein: { label: 'Protein', unit: 'g a day', min: 20, max: 400, habit: true },
  sleep: { label: 'Sleep hours', unit: 'hours', min: 4, max: 12, habit: true },
  waist: { label: 'Waist', unit: 'in', min: 15, max: 100 },
};

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const tenth = (n) => (n === null ? null : Math.round(n * 10) / 10);

// The real measurements behind a goal that is not a habit: [{date, value}], oldest first.
function points(goal, data, exercises) {
  if (goal.kind === 'weight' || goal.kind === 'waist') {
    return (data.body || []).filter((r) => r[goal.kind] > 0).map((r) => ({ date: r.date, value: r[goal.kind] })).sort((a, b) => a.date.localeCompare(b.date));
  }
  const list = allSeries(data.sessions || [], data.sets || [], exercises).get(goal.exId) || [];
  const normal = list.some((w) => !w.lighter) ? list.filter((w) => !w.lighter) : list;
  return normal.map((w) => ({ date: w.date, value: goal.kind === 'reps' ? w.maxReps : w.weight }));
}

// The value as it stood on a day. Lifts use the best of the 4 weeks up to then, else the latest one.
export function goalValue(goal, data, exercises, asOf, known = null) {
  const inWeek = (date, end = asOf) => date > addDays(end, -7) && date <= end;
  if (goal.kind === 'workouts') {
    const done = doneSessions(data).filter((s) => s.date <= asOf);
    return done.length ? done.filter((s) => inWeek(s.date)).length : null;
  }
  if (goal.kind === 'cardio') {
    const rows = (data.cardio || []).filter((c) => c.date <= asOf);
    return rows.length ? rows.filter((c) => inWeek(c.date)).reduce((sum, c) => sum + (c.minutes || 0), 0) : null;
  }
  if (goal.kind === 'steps' || goal.kind === 'sleep') {
    // Today's steps are still adding up.
    const end = goal.kind === 'steps' ? addDays(asOf, -1) : asOf;
    const key = goal.kind === 'steps' ? 'steps' : 'sleepHours';
    const value = mean((data.health || []).filter((r) => r[key] > 0 && inWeek(r.date, end)).map((r) => r[key]));
    return goal.kind === 'steps' && value !== null ? Math.round(value) : tenth(value);
  }
  if (goal.kind === 'protein') {
    const days = {};
    for (const f of data.food || []) if (f.protein != null && inWeek(f.date, addDays(asOf, -1))) days[f.date] = (days[f.date] || 0) + f.protein;
    const value = mean(Object.values(days));
    return value === null ? null : Math.round(value);
  }
  const list = (known || points(goal, data, exercises)).filter((p) => p.date <= asOf);
  if (!list.length) return null;
  if (goal.kind === 'weight' || goal.kind === 'waist') return list.at(-1).value;
  const recent = list.filter((p) => p.date > addDays(asOf, -28));
  return recent.length ? Math.max(...recent.map((p) => p.value)) : list.at(-1).value;
}

// Date the line through recent measurements reaches the target. Needs 4 measurements over 3 weeks.
export function estimateDate(list, target, now, today) {
  const recent = list.filter((p) => p.date > addDays(today, -84) && p.date <= today);
  if (recent.length < 4 || daysBetween(recent[0].date, recent.at(-1).date) < 21) return null;
  const xs = recent.map((p) => daysBetween(recent[0].date, p.date));
  const mx = mean(xs);
  const my = mean(recent.map((p) => p.value));
  const spread = xs.reduce((sum, x) => sum + (x - mx) ** 2, 0);
  const slope = xs.reduce((sum, x, i) => sum + (x - mx) * (recent[i].value - my), 0) / spread;
  const left = target - now;
  if (!slope || Math.sign(slope) !== Math.sign(left)) return null;
  const days = Math.ceil(left / slope);
  return days > 0 && days <= 730 ? addDays(today, days) : null;
}

export function goalState(goal, data, exercises, today) {
  const kind = GOAL_KINDS[goal.kind];
  if (!kind) return null;
  const known = kind.habit ? null : points(goal, data, exercises);
  const value = (date) => goalValue(goal, data, exercises, date, known);
  const now = value(today);
  const set = goal.setAt || today;
  const start = goal.start ?? value(set) ?? (known ? known.find((p) => p.date >= set)?.value : null) ?? null;
  const down = !kind.habit && start !== null && start > goal.target;
  let reached = false;
  let percent = null;
  if (now !== null) {
    if (kind.habit) {
      reached = now >= goal.target;
      percent = Math.floor(Math.min(1, now / goal.target) * 100);
    } else if (start !== null) {
      reached = down ? now <= goal.target : now >= goal.target;
      percent = reached ? 100 : start === goal.target ? 0 : Math.floor(Math.min(1, Math.max(0, (now - start) / (goal.target - start))) * 100);
    }
  }
  const before = value(addDays(today, -28));
  const history = kind.habit
    ? Array.from({ length: 12 }, (_, i) => addDays(today, -7 * (11 - i))).map((date) => ({ date, value: value(date) })).filter((p) => p.value !== null)
    : known.filter((p) => p.date > addDays(today, -183) && p.date <= today);
  return {
    now, start, percent, reached, history,
    change: now === null || before === null ? null : tenth(now - before),
    eta: kind.habit || reached || now === null ? null
      : goal.kind === 'weight' ? weightEta(data.body || [], goal.target, now, today)
        : estimateDate(known, goal.target, now, today),
    milestones: [25, 50, 75, 100].map((m) => ({ at: m, done: percent !== null && percent >= m })),
  };
}

// Body weight uses the same smoothed weekly rate as the calorie maths, over at least 3 weeks of weigh-ins.
function weightEta(body, target, now, today) {
  const recent = body.filter((r) => r.weight > 0 && r.date > addDays(today, -28) && r.date <= today).map((r) => r.date).sort();
  if (recent.length < 4 || daysBetween(recent[0], recent.at(-1)) < 14) return null;
  const { perWeek } = weightTrend(body, today);
  if (!perWeek || Math.abs(perWeek) < 0.05 || Math.sign(perWeek) !== Math.sign(target - now)) return null;
  const days = Math.ceil(((target - now) / perWeek) * 7);
  return days > 0 && days <= 730 ? addDays(today, days) : null;
}
