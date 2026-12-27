// Food log maths. Pure functions. A macro that was never typed in stays unknown (null), never 0.
import { addDays } from './generator.js';

export const MEALS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snack', 'Snack']];
export const MACROS = ['protein', 'carbs', 'fat', 'fibre'];
export const LIMITS = { kcal: 10000, protein: 500, carbs: 1500, fat: 500, fibre: 200 };
export const FULL_DAY = 800; // a day with less than this was probably not fully logged

export const mealForHour = (h) => (h >= 5 && h < 11 ? 'breakfast' : h >= 11 && h < 15 ? 'lunch' : h >= 17 && h < 22 ? 'dinner' : 'snack');

const known = (v) => typeof v === 'number' && Number.isFinite(v);

// Typed per-serving values times the servings. Returns null if calories are missing or anything is out of range.
export function foodValues(typed, servings = 1) {
  const times = Number(servings);
  if (!(times > 0 && times <= 20)) return null;
  const out = {};
  for (const [k, max] of Object.entries(LIMITS)) {
    const text = String(typed[k] ?? '').trim();
    if (!text) {
      if (k === 'kcal') return null;
      out[k] = null;
      continue;
    }
    const v = Number(text) * times;
    if (!(v >= 0 && v <= max)) return null;
    out[k] = k === 'kcal' ? Math.round(v) : Math.round(v * 10) / 10;
  }
  return out;
}

// The per-serving text to show when a saved row is edited.
export const perServingText = (row) => Object.fromEntries(Object.keys(LIMITS)
  .map((k) => [k, known(row[k]) ? String(Math.round((row[k] / (row.servings || 1)) * 100) / 100) : '']));

// Sums of what is known, and how many foods are missing each value.
export function dayTotals(rows) {
  const out = { count: rows.length, kcal: rows.reduce((n, f) => n + (f.kcal || 0), 0), unknown: {} };
  for (const k of MACROS) {
    const have = rows.filter((f) => known(f[k]));
    out[k] = have.length ? have.reduce((n, f) => n + f[k], 0) : null;
    out.unknown[k] = rows.length - have.length;
  }
  return out;
}

// The last 7 finished days. Returns {logged} alone until there are 4 logged days.
export function weekPattern(food, today, proteinTarget = null) {
  const days = {};
  const rows = food.filter((f) => f.date < today && f.date >= addDays(today, -7));
  for (const f of rows) (days[f.date] ||= []).push(f);
  const totals = Object.values(days).map(dayTotals);
  if (totals.length < 4) return { logged: totals.length };
  const full = totals.filter((t) => t.kcal >= FULL_DAY);
  const meals = MEALS.map(([id, label]) => ({ label, kcal: rows.filter((f) => f.meal === id).reduce((n, f) => n + f.kcal, 0) }))
    .filter((m) => m.kcal > 0).sort((a, b) => b.kcal - a.kcal);
  return {
    logged: totals.length,
    full: full.length,
    kcal: full.length ? Math.round(full.reduce((n, t) => n + t.kcal, 0) / full.length) : null,
    proteinDays: proteinTarget ? totals.filter((t) => t.protein !== null && t.protein >= proteinTarget).length : null,
    topMeal: meals[0]?.label ?? null,
  };
}

// Online food databases are being checked separately. Until then nothing is looked up.
export function lookupBarcode(code) {
  return null;
}
