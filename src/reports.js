// Goal, week and month maths. Pure functions: `data` holds the store arrays, null means "not enough data yet".
import { addDays, daysBetween, DAY_OFFSETS, DEFAULT_PROFILE } from './generator.js';
import { byId } from './exercises.js';
import { weightTrend } from './trends.js';
import { xpTotal } from './progression.js';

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
    days[f.date].protein += f.protein || 0;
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
    protein: mean(food.map((d) => d.protein)),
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
  const trainedToday = sessions.some((s) => s.date === today);
  const planned = weeks.flatMap((w) => w.days).filter((d) => d >= from && d <= to && (d < today || trainedToday)).length;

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
