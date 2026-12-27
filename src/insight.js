// One short daily insight, from your own numbers. Pure. Returns {title, text, why, action} or null.
import { addDays, daysBetween } from './generator.js';
import { weightTrend } from './trends.js';

export function dailyInsight({ S, today, target, exercises }) {
  const done = S.sessions.filter((s) => s.status === 'done');
  const last = [...done].sort((a, b) => b.startedAt - a.startedAt)[0];
  const daily = S.daily.find((d) => d.date === today);
  if (daily?.pain >= 2) return { title: 'Protect your shoulder today', text: 'Skip pressing and raising moves that bring the discomfort back. If it lasts, see a professional.', why: 'You reported shoulder discomfort in today’s check-in.', action: 'go:health' };
  if (daily?.sleep && daily?.feel && daily.sleep + daily.feel <= 4) return { title: 'Go lighter today', text: 'Choose the lighter version of your workout, or rest.', why: 'You rated your sleep and how you feel low this morning.', action: 'go:health' };

  if (last) {
    const sore = Object.entries(last.pain || {}).find(([, p]) => p.level >= 2);
    if (sore && daysBetween(last.date, today) <= 7) return { title: `Watch ${exercises[sore[0]].name.toLowerCase()}`, text: 'The app will suggest less weight next time. Swap the move if the discomfort returns.', why: 'You reported discomfort on it in your last workout.', action: 'go:train' };
  }
  const weigh = weightTrend(S.body, today);
  const yesterday = addDays(today, -1);
  const food = S.food.filter((f) => f.date === yesterday);
  const known = food.every((f) => f.protein != null); // unknown protein is never counted as none
  const protein = food.reduce((n, f) => n + (f.protein ?? 0), 0);
  if (food.length >= 2 && known && target?.protein && protein < target.protein * 0.8) return { title: 'More protein today', text: `Aim for ${target.protein} g. Spreading it over 3 or 4 meals makes it easier.`, why: `You logged ${Math.round(protein)} g yesterday, ${Math.round(target.protein - protein)} g under your target.`, action: 'go:food' };
  if (weigh.perWeek !== null && weigh.average && weigh.perWeek < -0.01 * weigh.average) return { title: 'Your weight is dropping fast', text: 'Eat a little more so you keep muscle.', why: `Your trend is ${Math.abs(weigh.perWeek).toFixed(1)} lb a week, more than 1% of your weight, over ${weigh.count} weigh-ins.`, action: 'go:progress' };
  const gain = bestGain(done, S.sets, exercises);
  if (gain && last && daysBetween(last.date, today) <= 3) return { title: `${gain.name} is moving up`, text: `Your top set went from ${gain.from} to ${gain.to} lb.`, why: `Best set per workout, over your last ${gain.sessions} workouts with this move.`, action: 'go:progress' };
  if (!S.body.some((r) => r.weight > 0)) return { title: 'Log your first weight', text: 'It sets your starting point, and your calorie target needs it.', why: 'No weigh-ins yet.', action: 'weight.open' };
  const latest = S.body.filter((r) => r.weight > 0).map((r) => r.date).sort().at(-1);
  if (daysBetween(latest, today) >= 4) return { title: 'Time for a weigh-in', text: 'Several a week make the 7-day average reliable.', why: `Your last one was ${daysBetween(latest, today)} days ago.`, action: 'weight.open' };
  return null;
}

function bestGain(done, sets, exercises) {
  let best = null;
  const order = [...done].sort((a, b) => a.startedAt - b.startedAt);
  for (const id of new Set(sets.map((s) => s.exId))) {
    if (exercises[id]?.unit !== 'lb') continue;
    const tops = order.map((s) => Math.max(0, ...sets.filter((x) => x.sessionId === s.id && x.exId === id).map((x) => x.weight))).filter(Boolean).slice(-4);
    if (tops.length >= 2 && tops.at(-1) > tops[0] && (!best || (tops.at(-1) - tops[0]) / tops[0] > best.share)) best = { name: exercises[id].name, from: tops[0], to: tops.at(-1), sessions: tops.length, share: (tops.at(-1) - tops[0]) / tops[0] };
  }
  return best;
}
