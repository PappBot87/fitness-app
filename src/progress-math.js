// Pure maths for the progress screens. No DOM, so node --test can check it.
import { addDays } from './generator.js';

export const LIMITS = { weight: [50, 700], waist: [20, 80], chest: [20, 80], arm: [6, 30], thigh: [10, 45], bodyFat: [3, 70] };
export const round1 = (n) => Math.round(n * 10) / 10;

// '' means "leave it alone" (null). Anything else must be a number inside the limits, else undefined.
export function readMeasure(text, kind) {
  if (String(text).trim() === '') return null;
  const [min, max] = LIMITS[kind];
  const n = round1(Number(text));
  return n >= min && n <= max ? n : undefined;
}

// One row a day: a new weight keeps the saved waist, and the other way round.
export const mergeBody = (old, date, { weight = null, waist = null }) => ({
  id: date, date, weight: weight ?? old?.weight ?? null, waist: waist ?? old?.waist ?? null,
});

// Weigh-ins oldest first, each with the average of the 7 days ending on it.
export function smoothed(body, days = 7) {
  const rows = body.filter((r) => r.weight > 0).sort((a, b) => a.date.localeCompare(b.date));
  return rows.map((r) => {
    const from = addDays(r.date, -days);
    const near = rows.filter((x) => x.date > from && x.date <= r.date);
    return { date: r.date, weight: r.weight, average: near.reduce((s, x) => s + x.weight, 0) / near.length };
  });
}

// Epley estimate of a one-rep max. Only trusted for 1 to 12 reps.
export const e1rm = (weight, reps) => (weight > 0 && reps >= 1 && reps <= 12 ? weight * (1 + reps / 30) : null);

// Per exercise, one point per finished workout. unit is 'lb', 'bw' (reps) or 'sec'.
export function strengthHistory(sessions, sets, exercises) {
  const done = new Map(sessions.filter((s) => s.status === 'done').map((s) => [s.id, s]));
  const byEx = new Map();
  for (const set of sets) {
    const session = done.get(set.sessionId);
    const unit = exercises[set.exId]?.unit;
    if (!session || !['lb', 'bw', 'sec'].includes(unit) || !(set.reps > 0) || (unit === 'lb' && !(set.weight > 0))) continue;
    if (!byEx.has(set.exId)) byEx.set(set.exId, new Map());
    const workouts = byEx.get(set.exId);
    if (!workouts.has(session.id)) workouts.set(session.id, { date: session.date, at: session.startedAt, sets: [] });
    workouts.get(session.id).sets.push(set);
  }
  return [...byEx].map(([exId, map]) => {
    const unit = exercises[exId].unit;
    const workouts = [...map.values()].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
    const points = workouts.map((w) => {
      const values = w.sets.map((s) => (unit === 'lb' ? e1rm(s.weight, s.reps) : s.reps)).filter((v) => v !== null);
      return values.length ? { date: w.date, value: Math.max(...values) } : null;
    }).filter(Boolean);
    const all = workouts.flatMap((w) => w.sets.map((s) => ({ ...s, date: w.date })));
    const heaviest = unit === 'lb' ? all.reduce((a, b) => (b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps) ? b : a)) : null;
    const best = points.length ? points.reduce((a, b) => (b.value > a.value ? b : a)) : null;
    return { exId, unit, workouts: workouts.length, points, best, heaviest, lastAt: workouts.at(-1).at };
  }).sort((a, b) => b.lastAt - a.lastAt);
}
