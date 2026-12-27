// Decides how the next week changes, from everything that was logged. Pure and careful:
// a rule only runs when there is enough data, and any warning sign blocks extra work.
import { addDays, daysBetween, adherence, isMain } from './generator.js';
import { byId } from './exercises.js';
import { dailyTarget } from './nutrition.js';
import { healthSignal, heartRange } from './health.js';
import { weightTrend, intakeAverage, cardioMinutes } from './trends.js';

const recent = (rows, today, days) => rows.filter((r) => r.date > addDays(today, -days) && r.date <= today);

// 'up' | 'flat' | 'stalled' | 'down', or null when fewer than 2 lifts were done twice or more.
export function liftingTrend(sessions, sets, today) {
  const normal = recent(sessions.filter((s) => s.status === 'done' && !s.lighter), today, 35).sort((a, b) => a.startedAt - b.startedAt);
  const history = {};
  for (const s of normal) {
    const best = {};
    for (const x of sets) {
      if (x.sessionId !== s.id || !(x.weight > 0) || byId[x.exId]?.unit !== 'lb') continue;
      // Estimated strength: weight, adjusted for the reps done and the reps left.
      best[x.exId] = Math.max(best[x.exId] || 0, x.weight * (1 + (x.reps + x.rir) / 30));
    }
    for (const [id, score] of Object.entries(best)) (history[id] ||= []).push({ date: s.date, score });
  }
  const lifts = Object.values(history).filter((h) => h.length >= 2);
  if (lifts.length < 2) return null;
  const max = (list) => Math.max(...list.map((p) => p.score));
  const down = lifts.filter((h) => h.at(-1).score < max(h.slice(0, -1)) * 0.95).length;
  const up = lifts.filter((h) => h.at(-1).score > h[0].score * 1.02).length;
  const stalled = lifts.filter((h) => h.length >= 4 && daysBetween(h[0].date, h.at(-1).date) >= 18 && max(h.slice(-3)) <= max(h.slice(0, -3)) * 1.01).length;
  if (down > lifts.length / 2) return 'down';
  if (stalled >= 2 && stalled > lifts.length / 2) return 'stalled';
  return up >= lifts.length / 2 ? 'up' : 'flat';
}

export function adaptPlan({ profile, today, weekIndex, previousPlan = null, sessions = [], sets = [], body = [], food = [], cardio = [], daily = [], health = [], nutrition = null, goals = null }) {
  const reasons = [];
  const lastDeload = previousPlan?.adapt?.lastDeload ?? null;
  const out = (o = {}) => ({ setsDelta: 0, walkDelta: 0, rirBump: 0, deload: false, restWalks: 2, pace: 'easy', ...o, reasons, lastDeload: o.deload ? weekIndex : lastDeload });

  const done = adherence(previousPlan, sessions);
  const week = recent(daily, today, 7);
  const sore = week.some((d) => d.sore);
  const badSleep = week.some((d) => d.sleep != null && d.sleep <= 2);
  const lowFeel = week.some((d) => d.feel != null && d.feel <= 2);
  const poorDays = week.filter((d) => d.sore || (d.sleep != null && d.sleep <= 2) || (d.feel != null && d.feel <= 2)).length;

  // Watch data, once there is some. It can always hold work back; it can only add easy steps.
  const watch = healthSignal(health, today);
  const strained = watch.level === 'strained';

  if (weekIndex < 2) {
    reasons.push(weekIndex === 0 ? 'Week 1 is a gentle start. Learn the moves and stop well short of your limit.' : 'Week 2 stays gentle so your body can get used to training.');
    let walkDelta = weekIndex === 1 && done >= 0.75 ? 1 : 0;
    if (walkDelta && (sore || badSleep || lowFeel)) walkDelta = 0;
    if (walkDelta) reasons.push('You did your workouts, so the walk can be a minute longer.');
    const rough = sore || badSleep || lowFeel || watch.level === 'strained';
    if (weekIndex === 1 && rough) reasons.push('No rest-day walks this week, so you can recover.');
    return out({ walkDelta, restWalks: weekIndex === 0 || rough ? 0 : 2 });
  }
  if (previousPlan && previousPlan.weekIndex < weekIndex - 1) {
    reasons.push('You had some time off. This week is easier so you can ease back in.');
    return out({ setsDelta: 2 - (previousPlan.baseSets ?? previousPlan.mainSets ?? 2), rirBump: 1, restWalks: strained ? 0 : 2 });
  }

  const trend = weightTrend(body, today);
  const rate = trend.perWeek;
  const fastLoss = rate !== null && rate < -0.01 * trend.average;
  const lifting = liftingTrend(sessions, sets, today);

  // Only days that look fully logged count, so a half-logged day is not read as eating too little.
  const dayKcal = {};
  for (const f of food) dayKcal[f.date] = (dayKcal[f.date] || 0) + f.kcal;
  const eaten = intakeAverage(food.filter((f) => dayKcal[f.date] >= 600), today, 14);
  const enoughFood = eaten.days >= 5;
  const goal = dailyTarget(nutrition, body, today);
  const floor = goal.kcal ? goal.kcal * 0.85 : trend.latest ? trend.latest * 10 : 1400;
  const lowIntake = enoughFood && eaten.kcal < floor;
  const proteinGoal = goal.protein ? goal.protein * 0.8 : trend.latest ? trend.latest * 0.6 : null;

  // Flat weight needs weigh-ins that cover two weeks or more.
  const three = recent(body, today, 21).filter((r) => r.weight > 0).map((r) => r.date).sort();
  const long = weightTrend(body, today, 21);
  const flat = long.perWeek !== null && daysBetween(three[0], three.at(-1)) >= 13 && Math.abs(long.perWeek) < 0.0025 * long.average;
  const losing = goals?.targetWeight > 0 && trend.latest !== null && goals.targetWeight < trend.latest - 1;

  const base = previousPlan?.baseSets ?? previousPlan?.mainSets ?? 2;
  let setsDelta = 0;
  let walkDelta = 0;
  if (done === null || done < 0.5) {
    setsDelta = done === null ? 0 : -1;
    reasons.push(done === null ? 'There is no last week to compare with, so the work stays the same.' : 'Fewer than half of last week\'s workouts were finished, so this week asks a bit less.');
  } else if (done >= 0.75) {
    walkDelta = 1;
    if (base < 3) setsDelta = 1;
    else if (base === 3 && weekIndex >= 6 && lifting === 'up' && profile.minutes >= 50) setsDelta = 1;
  } else {
    reasons.push('Some workouts were missed, so the work stays the same.');
  }

  if (flat && losing && done >= 0.75) {
    walkDelta = 2;
    reasons.push('Your weight has been flat for 2 weeks or more. A few more easy walk minutes would help. No food cut.');
  }
  if (cardioMinutes(cardio, today) >= 150 || recent(cardio, today, 7).filter((c) => c.effort === 'hard').length >= 3) {
    walkDelta = 0;
    reasons.push('You already did plenty of cardio last week, so the walk stays the same.');
  }

  const holdSets = () => { setsDelta = Math.min(setsDelta, 0); walkDelta = 0; };
  if (fastLoss) {
    holdSets();
    if (lifting === 'down') setsDelta = -1;
    reasons.push(lifting === 'down' || lowIntake
      ? `You are losing weight fast and ${lifting === 'down' ? 'your lifts are going down' : 'eating very little'}. No extra work. Try eating a bit more.`
      : 'You are losing more than 1% of your body weight a week. No extra work. Think about eating a bit more.');
  } else if (lifting === 'down') {
    holdSets();
    reasons.push('Your lifts dipped lately, so no extra work this week.');
  }
  if (lowIntake && !fastLoss) {
    holdSets();
    reasons.push('Your food log shows low calories, so no extra work. Try eating a bit more.');
  }
  if (sore || badSleep || lowFeel) {
    holdSets();
    const why = [sore && 'soreness', badSleep && 'poor sleep', lowFeel && 'feeling low'].filter(Boolean).join(' and ');
    reasons.push(`You reported ${why} this week, so no extra work is added.`);
  }

  if (strained) {
    holdSets();
    reasons.push(`Your watch shows some strain: ${watch.flags.join(', and ')}. No extra work this week.`);
  }

  const tired = poorDays >= 3 || (strained && poorDays >= 1);
  const stalled = lifting === 'stalled' && (lastDeload === null || weekIndex - lastDeload >= 4);
  const deload = tired || stalled;
  if (deload) {
    setsDelta = Math.min(setsDelta, 0);
    walkDelta = 0;
    reasons.push(tired ? 'Several days of poor recovery, so this is a lighter week.' : 'Your lifts have stopped moving up, so this is a lighter week to recover.');
  }

  // Rest-day walks go first when recovery is poor.
  const warned = strained || sore || badSleep || lowFeel || deload || fastLoss || lowIntake;
  const restWalks = warned ? 0 : 2;
  if (warned && profile.restWalks !== false) reasons.push('No rest-day walks this week, so you can recover.');

  // A brisker walk needs 4 weeks of training, good attendance and watch numbers at or better than normal.
  const zone = heartRange('easy', nutrition?.birthYear, watch.baseline.restingHr, today);
  const pulse = recent(cardio, today, 14).filter((c) => c.effort === 'easy' && c.kind === 'walk' && c.avgHr > 0).map((c) => c.avgHr);
  const pushing = zone && pulse.length >= 3 && pulse.reduce((a, b) => a + b, 0) / pulse.length > zone[1] + 5;
  const pace = watch.level === 'good' && zone && !pushing && !warned && lifting !== 'down' && weekIndex >= 4 && done >= 0.75 ? 'steady' : 'easy';
  if (pushing) {
    walkDelta = 0;
    reasons.push('Your heart rate ran high on easy walks. Slow down a little; the time stays the same.');
  } else if (pace === 'steady') {
    walkDelta = 0;
    reasons.push('Your watch numbers look good, so a slightly brisker workout walk is an option. Not a longer one.');
  }

  // Said last, once every warning has had its turn, so it never contradicts them.
  if (done >= 0.75) reasons.unshift(!deload && (setsDelta > 0 || walkDelta > 0) ? 'You did most of last week\'s workouts, so you can build a little.' : 'You did most of last week\'s workouts. Well done.');
  if (enoughFood && proteinGoal && eaten.protein !== null && eaten.protein < proteinGoal) reasons.push('Tip: more protein would help you recover.');
  const missing = [
    rate === null && 'weigh-ins (4 over 10 days)',
    lifting === null && 'lifts (the same moves done twice)',
    !enoughFood && 'food logs (5 full days)',
    !week.some((d) => d.sleep != null) && 'recovery checks',
  ].filter(Boolean);
  if (missing.length) reasons.push(`Not enough data yet for: ${missing.join(', ')}.`);
  return out({ setsDelta, walkDelta, rirBump: deload ? 1 : 0, deload, restWalks, pace, range: heartRange(pace, nutrition?.birthYear, watch.baseline.restingHr, today) });
}

// What today's sleep, feel and soreness answers suggest. null until sleep and feel are answered.
export function readiness(day) {
  if (day?.sleep == null || day?.feel == null) return null;
  const { sleep, feel, sore } = day;
  if (feel <= 1 || (sleep <= 1 && feel <= 2) || (sore && (sleep <= 2 || feel <= 2))) {
    return { level: 'recover', title: 'Recover today', text: 'Rest or take an easy walk. If you still want to train, go lighter.' };
  }
  if (sore || sleep <= 2 || feel <= 2) return { level: 'lighter', title: 'Go lighter', text: 'Do a bit less today and keep every set comfortable.' };
  return { level: 'go', title: 'Go as planned', text: 'You look ready. Stop any move that hurts.' };
}

// One set fewer for each main lift, never below one.
export const lightenDay = (day) => ({ ...day, exercises: day.exercises.map((ex) => (isMain(ex.exId) ? { ...ex, sets: Math.max(1, ex.sets - 1) } : ex)) });
