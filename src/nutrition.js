// Daily calorie, protein, fat, carb and fibre targets. Pure functions. These are estimates, not medical advice.
import { addDays, daysBetween } from './generator.js';
import { weightTrend, intakeAverage } from './trends.js';

export const ACTIVITY = {
  low: { factor: 1.2, label: 'Mostly sitting' },
  light: { factor: 1.375, label: 'Light (1 to 3 workouts)' },
  moderate: { factor: 1.55, label: 'Active (3 to 5 workouts)' },
  high: { factor: 1.725, label: 'Very active (6 or more)' },
};
export const PACES = {
  keep: { rate: 0, label: 'Keep weight' },
  slow: { rate: 0.005, label: 'Lose slowly' },
  steady: { rate: 0.0075, label: 'Lose steadily' },
};
export const MAX_DEFICIT = 750;
export const MAX_DEFICIT_SHARE = 0.25;
export const PROTEIN_CAP = 200;
export const MAX_STEP = 150;
const KCAL_PER_LB = 3500;
const PARTIAL_DAY = 800; // a day with less than this was probably not fully logged

const up10 = (n) => Math.ceil(n / 10 - 1e-9) * 10;

export const latestWeight = (bodyRows, today) => bodyRows
  .filter((r) => r.weight > 0 && r.date <= today)
  .sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.weight ?? null;

// The weight the targets use: the average of the last 7 days when there are 3 or more
// weigh-ins in them, so one reading cannot swing the target. Otherwise the latest one.
export function targetWeight(bodyRows, today) {
  const week = bodyRows.filter((r) => r.weight > 0 && r.date <= today && r.date > addDays(today, -7));
  if (week.length >= 3) return { weightLb: week.reduce((n, r) => n + r.weight, 0) / week.length, averaged: true };
  return { weightLb: latestWeight(bodyRows, today), averaged: false };
}

// Estimates. Fat is about 30% of calories and at least 0.6 g per kg of body weight.
export const fatTarget = (kcal, weightLb) => Math.round(Math.max((0.3 * kcal) / 9, (0.6 * weightLb) / 2.20462));
// Carbs are whatever calories are left after protein (4 per g) and fat (9 per g).
export const carbTarget = (kcal, protein, fat) => Math.max(0, Math.round((kcal - 4 * protein - 9 * fat) / 4));
// 14 g of fibre per 1000 calories.
export const fibreTarget = (kcal) => Math.round((14 * kcal) / 1000);

// Mifflin-St Jeor resting burn.
export function restingBurn({ sex, age, heightIn, weightLb }) {
  return 10 * (weightLb / 2.20462) + 6.25 * heightIn * 2.54 - 5 * age + (sex === 'male' ? 5 : -161);
}

function missingFor(n, weightLb, age) {
  const missing = [];
  if (n.sex !== 'male' && n.sex !== 'female') missing.push('sex');
  if (!(age >= 13 && age <= 100)) missing.push('birth year');
  if (!(n.heightIn >= 48 && n.heightIn <= 96)) missing.push('height');
  if (!ACTIVITY[n.activity]) missing.push('activity level');
  if (!weightLb) missing.push('a weigh-in');
  return missing;
}

// Also returns bmr, maintenance and `limited` (a safety limit changed the number).
export function dailyTarget(nutrition, bodyRows, today) {
  const n = nutrition || {};
  const { weightLb, averaged } = targetWeight(bodyRows || [], today);
  const age = Number(today.slice(0, 4)) - n.birthYear;
  const missing = missingFor(n, weightLb, age);
  if (missing.length) return { kcal: null, protein: null, missing };
  const bmr = restingBurn({ sex: n.sex, age, heightIn: n.heightIn, weightLb });
  const maintenance = Math.max(bmr, bmr * ACTIVITY[n.activity].factor + (n.adjust || 0));
  const underweight = (703 * weightLb) / n.heightIn ** 2 < 18.5; // body mass index
  const floor = up10(underweight ? maintenance : Math.max(bmr, maintenance - Math.min(MAX_DEFICIT, MAX_DEFICIT_SHARE * maintenance)));
  // No weight-loss target for people still growing or already underweight.
  const rate = age < 18 || underweight ? 0 : (PACES[n.pace]?.rate ?? 0);
  const wanted = n.kcalOverride > 0 ? n.kcalOverride : maintenance - (rate * weightLb * KCAL_PER_LB) / 7;
  const kcal = Math.max(floor, up10(wanted));
  const protein = n.proteinOverride > 0
    ? Math.min(400, Math.round(n.proteinOverride))
    : Math.min(PROTEIN_CAP, Math.round((1.6 * weightLb) / 2.20462 / 5) * 5);
  const fat = fatTarget(kcal, weightLb);
  return { kcal, protein, fat, carbs: carbTarget(kcal, protein, fat), fibre: fibreTarget(kcal), averaged, missing, bmr: Math.round(bmr), maintenance: Math.round(maintenance), limited: up10(wanted) < floor };
}

// Compares the formula with what really happened. Returns {change, reason} or null. Never applies itself.
export function maintenanceSuggestion(nutrition, bodyRows, food, today) {
  const now = dailyTarget(nutrition, bodyRows, today);
  if (now.missing.length || nutrition.kcalOverride > 0) return null;
  if (nutrition.reviewedOn && daysBetween(nutrition.reviewedOn, today) < 7) return null;

  const totals = {};
  for (const f of food) totals[f.date] = (totals[f.date] || 0) + f.kcal;
  const full = food.filter((f) => totals[f.date] >= PARTIAL_DAY);
  const recent = full.filter((f) => f.date < today && f.date >= addDays(today, -21));
  if (!recent.some((f) => f.date <= addDays(today, -14))) return null;
  const intake = intakeAverage(full, today, 21);
  const { perWeek } = weightTrend(bodyRows, today, 21);
  if (intake.days < 10 || !Number.isFinite(perWeek)) return null;

  const real = intake.kcal - (perWeek * KCAL_PER_LB) / 7;
  const gap = real - now.maintenance;
  const change = Math.round(Math.max(-MAX_STEP, Math.min(MAX_STEP, gap)) / 10) * 10;
  if (Math.abs(change) < 50) return null;
  const moved = Math.abs(perWeek) < 0.1 ? 'held steady' : `${perWeek < 0 ? 'fell' : 'rose'} ${Math.abs(perWeek).toFixed(1)} lb a week`;
  const next = dailyTarget({ ...nutrition, adjust: (nutrition.adjust || 0) + change }, bodyRows, today);
  if (next.kcal === now.kcal) return null;
  return {
    change,
    kcal: next.kcal,
    reason: `You ate about ${Math.round(intake.kcal / 10) * 10} a day and your weight ${moved}, so you seem to burn ${change > 0 ? 'more' : 'less'} than first guessed.`,
  };
}
