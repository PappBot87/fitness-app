// Shared summaries of logged data. Pure functions; null means "not enough data yet".
import { addDays, daysBetween } from './generator.js';

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const within = (rows, today, days) => rows.filter((r) => r.date > addDays(today, -days) && r.date <= today);

// Body weight smoothed over a week, and the change per week (least-squares line).
// The rate needs at least 4 weigh-ins spread over 10 or more days.
export function weightTrend(body, today, days = 28) {
  const rows = within(body, today, days).filter((r) => r.weight > 0).sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length) return { latest: null, average: null, perWeek: null, count: 0 };
  const latest = rows.at(-1).weight;
  const recent = within(rows, today, 7);
  const average = recent.length ? mean(recent.map((r) => r.weight)) : latest;
  const xs = rows.map((r) => daysBetween(rows[0].date, r.date));
  let perWeek = null;
  if (rows.length >= 4 && xs.at(-1) >= 10) {
    const mx = mean(xs);
    const my = mean(rows.map((r) => r.weight));
    const top = xs.reduce((sum, x, i) => sum + (x - mx) * (rows[i].weight - my), 0);
    perWeek = (top / xs.reduce((sum, x) => sum + (x - mx) ** 2, 0)) * 7;
  }
  return { latest, average, perWeek, count: rows.length };
}

// Average daily intake over complete logged days. Today is excluded because it is unfinished.
export function intakeAverage(food, today, days = 14) {
  const totals = {};
  for (const f of within(food, addDays(today, -1), days)) {
    totals[f.date] ||= { kcal: 0, protein: 0, unknown: false };
    totals[f.date].kcal += f.kcal;
    if (f.protein == null) totals[f.date].unknown = true; else totals[f.date].protein += f.protein;
  }
  const list = Object.values(totals);
  if (!list.length) return { days: 0, kcal: null, protein: null };
  const known = list.filter((t) => !t.unknown); // a day with an unknown protein amount says nothing about protein
  return { days: list.length, kcal: mean(list.map((t) => t.kcal)), protein: known.length ? mean(known.map((t) => t.protein)) : null };
}

export const cardioMinutes = (cardio, today, days = 7) => within(cardio, today, days).reduce((sum, c) => sum + c.minutes, 0);
