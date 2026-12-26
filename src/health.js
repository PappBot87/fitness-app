// Watch data compared with your own normal, never with other people. Pure functions.
// Rows come from the `health` store: {date, sleepHours, hrv, restingHr, stress}; any value may be null.
import { addDays } from './generator.js';

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const spread = (list) => { const m = mean(list); return Math.sqrt(mean(list.map((v) => (v - m) ** 2))); };

// worse: the direction that means strain. min: the smallest change that counts, so tiny shifts are ignored.
const METRICS = {
  hrv: { worse: -1, min: (base) => base * 0.07, text: 'heart rate variability is lower than your normal' },
  restingHr: { worse: 1, min: () => 3, text: 'resting heart rate is higher than your normal' },
  sleepHours: { worse: -1, min: () => 0.75, text: 'you slept less than your normal' },
  stress: { worse: 1, min: () => 8, text: 'stress is higher than your normal' },
};

// Last `recentDays` against the 28 days before them. A metric needs 14 baseline days and
// readings on more than half of the recent days. level is null until 2 metrics qualify.
export function healthSignal(health, today, recentDays = 7) {
  const cut = addDays(today, -recentDays);
  const start = addDays(cut, -28);
  const out = { level: null, flags: [], baseline: {}, recent: {} };
  let used = 0;
  let better = 0;
  for (const [key, m] of Object.entries(METRICS)) {
    const values = (from, to) => health.filter((r) => r.date > from && r.date <= to && r[key] > 0).map((r) => r[key]);
    const base = values(start, cut);
    const now = values(cut, today);
    if (base.length < 14 || now.length <= recentDays / 2) continue;
    used++;
    out.baseline[key] = mean(base);
    out.recent[key] = mean(now);
    const change = (out.recent[key] - out.baseline[key]) * m.worse;
    if (change >= Math.max(m.min(out.baseline[key]), spread(base) * 0.75)) out.flags.push(m.text);
    else if (change <= 0) better++;
  }
  if (used >= 2) out.level = out.flags.length >= 2 ? 'strained' : out.flags.length ? 'watch' : better >= 2 ? 'good' : 'normal';
  return out;
}

// Walking heart rate range from age and your own resting rate (heart rate reserve).
// Both paces stay in the moderate zone. null when age or resting rate is unknown.
export function heartRange(pace, birthYear, restingHr, today) {
  const age = Number(today.slice(0, 4)) - birthYear;
  if (!(age >= 18 && age <= 100) || !(restingHr >= 30 && restingHr <= 110)) return null;
  const reserve = 208 - 0.7 * age - restingHr;
  const [low, high] = pace === 'steady' ? [0.5, 0.6] : [0.35, 0.5];
  return [Math.round(restingHr + reserve * low), Math.round(restingHr + reserve * high)];
}
