import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proposeChanges, applyAnswers, planOptions, plannedFocus, outcome } from '../src/coach.js';
import { generateWeek, DEFAULT_PROFILE, addDays } from '../src/generator.js';
import { adaptPlan } from '../src/adapt.js';

const profile = { ...DEFAULT_PROFILE, startDate: '2026-01-04' };
const none = { sessions: [], sets: [], body: [], food: [], cardio: [], daily: [], health: [] };
function world(weeks, { finish = 1, weight = (w) => 30 + w * 5, reps = () => 10, pain = {}, focus = null, p = profile } = {}) {
  const data = { ...none, sessions: [], sets: [], plans: [], daily: [] };
  let previousPlan = null;
  for (let w = 0; w < weeks; w++) {
    const plan = { ...generateWeek({ profile: p, weekIndex: w, previousPlan, sessions: data.sessions, focus }) };
    plan.baseSets = plan.mainSets;
    plan.days.forEach((day, i) => {
      if (i >= plan.days.length * finish) return;
      const id = `s${w}-${i}`;
      data.sessions.push({ id, planId: plan.id, dayIndex: i, date: day.date, status: 'done', startedAt: Date.parse(day.date), day, pain });
      for (const ex of day.exercises) data.sets.push({ id: `${id}|${ex.exId}|1`, sessionId: id, exId: ex.exId, n: 1, weight: weight(w), reps: reps(w), rir: 2 });
    });
    data.plans.push(plan);
    previousPlan = plan;
  }
  return { data, previousPlan };
}
function next(weeks, options = {}, log = []) {
  const p = options.p || profile;
  const { data, previousPlan } = world(weeks, options);
  const today = addDays(p.startDate, weeks * 7);
  const adapt = adaptPlan({ profile: p, today, weekIndex: weeks, previousPlan, ...data, ...(options.data || {}) });
  const args = { profile: p, weekIndex: weeks, previousPlan, sessions: data.sessions };
  const plan = generateWeek({ ...args, adapt, ...planOptions({ log, mine: [], previousPlan, weekIndex: weeks }) });
  const wanted = proposeChanges({ profile: p, today, weekIndex: weeks, previousPlan, adapt, plan, data: { ...data, ...(options.data || {}) }, log })
    .map((c) => ({ ...c, weekIndex: weeks, status: c.auto ? 'accepted' : 'proposed' }));
  const build = (mine) => generateWeek({ ...args, adapt: applyAnswers(adapt, mine), ...planOptions({ log: [...log, ...mine], mine, previousPlan, weekIndex: weeks }) });
  return { wanted, build, previousPlan, data, adapt };
}
const answer = (list, status) => list.map((c) => ({ ...c, status }));

test('more work waits for a yes, and a no keeps the week as it was', () => {
  const { wanted, build, previousPlan } = next(2);
  const sets = wanted.find((c) => c.key === 'sets');
  assert.equal(sets.auto, false);
  for (const key of ['what', 'why', 'expect', 'review']) assert.ok(sets[key].length > 10, key);
  assert.ok(sets.evidence[0].includes('4 of 4'));
  assert.equal(build(wanted).mainSets, previousPlan.mainSets);
  assert.equal(build(wanted).walkMinutes, previousPlan.walkMinutes);
  assert.equal(build(answer(wanted, 'accepted')).mainSets, 3);
  assert.ok(build(answer(wanted, 'accepted')).walkMinutes > previousPlan.walkMinutes);
  assert.equal(build(answer(wanted, 'declined')).mainSets, previousPlan.mainSets);
});

test('a refused step up is not offered again for two weeks', () => {
  const has = (log) => next(2, {}, log).wanted.some((c) => c.key === 'sets');
  assert.ok(has([]));
  assert.ok(!has([{ key: 'sets', status: 'declined', weekIndex: 1 }]));
  assert.ok(has([{ key: 'sets', status: 'declined', weekIndex: -1 }]));
  const { wanted, build, previousPlan } = next(2, {}, [{ key: 'sets', status: 'declined', weekIndex: 1 }]);
  assert.equal(build(answer(wanted, 'accepted')).mainSets, previousPlan.mainSets);
});

test('protective changes apply at once and can be undone', () => {
  const daily = [1, 2, 3].map((n) => ({ date: addDays(profile.startDate, 28 - n), sore: true, sleep: 2, feel: 2 }));
  const { wanted, build } = next(4, { data: { daily } });
  const deload = wanted.find((c) => c.key === 'deload');
  assert.equal(deload.auto, true);
  assert.equal(build(wanted).adapt.deload, true);
  assert.equal(build(wanted.map((c) => (c.key === 'deload' ? { ...c, status: 'reversed' } : c))).adapt.deload, false);
  assert.ok(!wanted.some((c) => c.key === 'focus'), 'no new block in a lighter week');
});

test('blocks follow the goals and only start after a yes', () => {
  const p = { ...profile, objective: 'strength', objective2: 'cardio' };
  assert.equal(plannedFocus(p, 3), 'base');
  assert.equal(plannedFocus(p, 4), 'strength');
  assert.equal(plannedFocus(p, 8), 'muscle');
  assert.equal(plannedFocus(p, 12), 'cardio');
  const { wanted, build } = next(4, { p });
  const main = (plan) => plan.days[0].exercises[0];
  assert.equal(main(build(wanted)).repMin, 8);
  assert.equal(main(build(answer(wanted, 'accepted'))).repMin, 6);
  assert.equal(build(answer(wanted, 'accepted')).focus, 'strength');
  const careful = next(4, { p: { ...p, protect: ['shoulder'] } });
  const press = careful.build(answer(careful.wanted, 'accepted')).days[0].exercises.find((x) => ['flat-press', 'incline-press'].includes(x.exId));
  assert.equal(press.repMin, 8, 'presses stay lighter when the shoulder needs care');
});

test('repeated discomfort swaps the move at once; one time does not', () => {
  const hurt = next(3, { pain: { 'one-arm-row': { level: 2 }, 'flat-press': { level: 2 } } });
  const swap = hurt.wanted.find((c) => c.key === 'swap:flat-press');
  assert.equal(swap.auto, true);
  assert.ok(!hurt.build(hurt.wanted).days.some((d) => d.exercises.some((x) => x.exId === 'flat-press')));
  assert.ok(!next(3, { pain: { 'flat-press': { level: 1 } } }).wanted.some((c) => c.key.startsWith('swap:flat-press') && c.auto));
});

test('at the heaviest dumbbells the answer is more reps, not more weight', () => {
  const { wanted, build } = next(6, { weight: () => 90, reps: (w) => 12 + w });
  const reps = wanted.find((c) => c.key.startsWith('reps:'));
  assert.ok(reps, 'offered');
  const ex = build(answer(wanted, 'accepted')).days.flatMap((d) => d.exercises).find((x) => x.exId === reps.from);
  assert.deepEqual([ex.repMin, ex.repMax, ex.slow], [12, 20, true]);
});

test('an outcome only states what was logged', () => {
  const { data, previousPlan } = world(4);
  assert.match(outcome({ status: 'accepted' }, previousPlan, data), /4 of 4 workouts done, no rough recovery days/);
  assert.equal(outcome({ status: 'declined' }, previousPlan, data), '');
});
