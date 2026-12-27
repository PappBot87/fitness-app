// Made-up history for screenshots and long-run tests. Not anyone's real data.
import { generateWeek, addDays, todayIso } from '../src/generator.js';

export function sample({ days = 90, today = todayIso(), name = 'Sam' } = {}) {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const start = addDays(today, -Math.floor(days / 7) * 7);
  const profile = { startDate: start, name, daysPerWeek: 4, minutes: 50, equipment: ['dumbbells', 'bench', 'incline', 'treadmill'], maxWeight: 90, step: 5, protect: ['shoulder'], place: 'home', bodyUnit: 'lb' };
  const at = (date, h) => new Date(`${date}T${String(h).padStart(2, '0')}:00:00`).getTime();
  const out = { kv: [{ key: 'profile', value: profile }, { key: 'nutrition', value: { sex: 'male', birthYear: 1985, heightIn: 70, activity: 'light', pace: 'slow' } }, { key: 'goals', value: { targetDate: addDays(today, 180), targetWeight: 185, targetWaist: null, reason: 'Sample goal', setAt: start } }],
    plans: [], sessions: [], sets: [], body: [], weighins: [], food: [], cardio: [], daily: [], health: [] };
  let previousPlan = null;
  for (let w = 0; w * 7 <= days; w++) {
    const plan = generateWeek({ profile, weekIndex: w, previousPlan, sessions: out.sessions });
    out.plans.push(plan);
    previousPlan = plan;
    plan.days.forEach((day, i) => {
      if (day.date >= today || rnd() < 0.12) return;
      const id = `s-${at(day.date, 18)}`;
      out.sessions.push({ id, planId: plan.id, dayIndex: i, date: day.date, title: day.title, day, place: 'home', lighter: false, status: 'done', startedAt: at(day.date, 18), finishedAt: at(day.date, 18) + (42 + Math.round(rnd() * 12)) * 60000, checks: {}, restEndsAt: null });
      out.cardio.push({ id: `cardio-${id}-fin-0`, date: day.date, at: at(day.date, 18), kind: 'walk', minutes: plan.walkMinutes, effort: 'easy', distance: null, avgHr: null, sessionId: id });
      for (const ex of day.exercises) for (let n = 1; n <= ex.sets; n++) out.sets.push({ id: `${id}|${ex.exId}|${n}`, sessionId: id, exId: ex.exId, n, weight: 20 + Math.floor(w / 3) * 5 + (ex.exId.includes('dead') ? 15 : 0), reps: 8 + ((w + n) % 5), rir: 2 + Math.floor(rnd() * 2), at: at(day.date, 18) + n * 120000 });
    });
  }
  for (let d = 0; d <= days; d++) {
    const date = addDays(start, d);
    if (date > today) break;
    if (rnd() > 0.2) { const lb = Math.round((206 - d * 0.09 + (rnd() - 0.5) * 2.4) * 10) / 10; out.body.push({ id: date, date, weight: lb, waist: d % 14 ? null : Math.round((39 - d * 0.02) * 10) / 10 }); out.weighins.push({ id: `w-${date}`, date, at: at(date, 7), lb, note: '', source: 'manual', sourceId: null }); }
    if (d >= days - 40) for (const [h, meal, title, kcal, protein, carbs, fat] of [[8, 'breakfast', 'Oats and berries', 460, 22, 68, 11], [13, 'lunch', 'Chicken rice bowl', 680, 52, 74, 18], [19, 'dinner', 'Salmon and potatoes', 640, 44, 52, 26]]) if (date < today || h < 14) out.food.push({ id: `f-${date}-${h}`, date, at: at(date, h), name: title, meal, kcal: kcal + Math.round(rnd() * 80), protein, carbs, fat, fibre: 7, photo: null });
    out.daily.push({ id: date, date, creatine: true, shake: rnd() > 0.4, sleep: 3 + Math.round(rnd() * 2), feel: 3 + Math.round(rnd()), sore: rnd() > 0.7 });
  }
  return out;
}

// Made-up watch rows for screenshots (tests/shots.js with WATCH=1).
export function watch({ days = 60, today = todayIso() } = {}) {
  const hourly = [40, 60, 90, 60, 55, 120, 342, 300, 520, 95, 260, 230, 490, 660, 918, 530, 550, 340, 250, 300, 370, 170, 92, 0];
  const health = [];
  for (let back = days - 1; back >= 0; back--) {
    const date = addDays(today, -back);
    const wave = Math.round(Math.sin(back / 3) * 2);
    const steps = back ? 6200 + ((back * 977) % 4200) : hourly.reduce((a, b) => a + b, 0);
    let at = new Date(`${addDays(date, -1)}T23:00:00`).getTime();
    const stages = [['light', 30], ['deep', 6], ['light', 36], ['awake', 14], ['rem', 34], ['light', 26], ['rem', 8], ['light', 90], ['deep', 40], ['light', 20], ['rem', 66], ['awake', 10], ['light', 62], ['deep', 8], ['rem', 8], ['light', 4]]
      .map(([stage, min]) => ({ stage, start: at, end: (at += min * 60000) }));
    const sum = (k) => stages.filter((s) => s.stage === k).reduce((n, s) => n + (s.end - s.start) / 60000, 0);
    health.push({ id: date, date, source: 'garmin', syncedAt: new Date(`${today}T09:38:00`).toISOString(), sleepHours: back ? 7 + wave / 4 : (sum('rem') + sum('light') + sum('deep')) / 60, hrv: 52 + wave, restingHr: 58 + wave, stress: 30 - wave, steps,
      stepsHourly: back ? null : hourly, sleep: { awake: sum('awake'), rem: sum('rem'), light: sum('light'), deep: sum('deep'), stages }, bodyBattery: { low: 22, high: 81 }, activeKcal: 430 + wave * 20, intensityMinutes: 24, floors: 6 });
  }
  return { health };
}
