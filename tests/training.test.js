// Adapting the plan, home and gym swaps, lighter days. All sample data is made up.
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { adaptPlan, liftingTrend, readiness, lightenDay } from '../src/adapt.js';
import { generateWeek, placeDay, swapOptions, swapExercise, slotOf, allowed, addDays, DEFAULT_PROFILE } from '../src/generator.js';
import { currentWeight, lighterWeight } from '../src/progression.js';
import { EXERCISES, byId } from '../src/exercises.js';
import { toShown, toStored, comparable, earlierLike, improvements } from '../src/features/training.js';

const start = '2030-01-06';
const profile = { ...DEFAULT_PROFILE, startDate: start };
const today = addDays(start, 42); // start of week 7
const ago = (n) => addDays(today, -n);
const previous = { id: 'week-5', weekIndex: 5, mainSets: 3, baseSets: 3, walkMinutes: 12, days: [{}, {}, {}, {}] };

const finished = (n = 4) => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, planId: 'week-5', dayIndex: i, status: 'done', date: ago(7 - i), startedAt: 1000 + i }));
// Two lifts trained once every 5 days with the given weights, oldest first.
function lifts(weights) {
  const sessions = weights.map((_, i) => ({ id: `l${i}`, status: 'done', date: ago((weights.length - i) * 5), startedAt: i }));
  const sets = weights.flatMap((w, i) => ['flat-press', 'one-arm-row'].map((exId) => ({ sessionId: `l${i}`, exId, weight: w, reps: 10, rir: 2 })));
  return { sessions, sets };
}
const weighIns = (perWeek, days = 21) => Array.from({ length: Math.floor(days / 3) + 1 }, (_, i) => ({ date: ago(days - i * 3), weight: 200 + (perWeek * i * 3) / 7 }));
const meals = (kcal, protein) => Array.from({ length: 7 }, (_, i) => ({ date: ago(i + 1), kcal, protein }));
const run = (extra = {}, lifting = [20, 20, 25, 25]) => {
  const l = lifting ? lifts(lifting) : { sessions: [], sets: [] };
  return adaptPlan({ profile, today, weekIndex: 6, previousPlan: previous, body: weighIns(-0.5), food: meals(2400, 160), daily: [{ date: ago(1), sleep: 4, feel: 4, sore: false }], ...extra, sets: l.sets, sessions: [...finished(extra.done ?? 4), ...l.sessions] });
};
const says = (r, re) => assert.ok(r.reasons.some((t) => re.test(t)), `${re} not in ${JSON.stringify(r.reasons)}`);

test('a good week builds a little, and nothing is missing', () => {
  const r = run();
  assert.deepEqual([r.setsDelta, r.walkDelta, r.deload, r.rirBump], [1, 1, false, 0]);
  assert.ok(!r.reasons.some((t) => /Not enough data/.test(t)));
  assert.deepEqual(run(), r);
});

test('the first two weeks stay gentle', () => {
  assert.equal(adaptPlan({ profile, today, weekIndex: 0 }).walkDelta, 0);
  const two = adaptPlan({ profile, today, weekIndex: 1, previousPlan: { id: 'week-5', weekIndex: 0, days: [{}, {}, {}, {}] }, sessions: finished() });
  assert.deepEqual([two.setsDelta, two.walkDelta], [0, 1]);
});

test('with no data it says what is missing and adds nothing risky', () => {
  const r = adaptPlan({ profile, today, weekIndex: 3, previousPlan: { id: 'week-2', weekIndex: 2, days: [{}] } });
  assert.deepEqual([r.setsDelta, r.walkDelta, r.deload], [-1, 0, false]);
  for (const re of [/weigh-ins/, /lifts/, /food logs/, /recovery checks/]) says(r, re);
  assert.equal(adaptPlan({ profile, today, weekIndex: 3 }).setsDelta, 0);
});

test('fast weight loss with falling lifts or low food holds or cuts, and never adds cardio', () => {
  const down = run({ body: weighIns(-3) }, [30, 30, 30, 20]);
  assert.deepEqual([down.setsDelta, down.walkDelta], [-1, 0]);
  says(down, /eating a bit more/);
  const hungry = run({ body: weighIns(-3), food: meals(1300, 160) });
  assert.deepEqual([hungry.setsDelta, hungry.walkDelta], [0, 0]);
  says(hungry, /eating very little/);
  const alone = run({ body: weighIns(-3) });
  assert.deepEqual([alone.setsDelta, alone.walkDelta], [0, 0]);
});

test('low food alone adds nothing, half logged days are ignored, low protein is only a tip', () => {
  assert.deepEqual([run({ food: meals(1300, 160) }).setsDelta, run({ food: meals(1300, 160) }).walkDelta], [0, 0]);
  const partial = run({ food: meals(300, 20) });
  assert.equal(partial.setsDelta, 1);
  says(partial, /food logs/);
  const lowProtein = run({ food: meals(2400, 50) });
  assert.equal(lowProtein.setsDelta, 1);
  says(lowProtein, /Tip: more protein/);
});

test('flat weight on a fat loss goal adds easy walking, not a food cut', () => {
  const r = run({ body: weighIns(0), goals: { targetWeight: 180 } });
  assert.equal(r.walkDelta, 2);
  says(r, /No food cut/);
  assert.equal(run({ body: weighIns(0), goals: { targetWeight: 220 } }).walkDelta, 1);
  assert.equal(run({ body: weighIns(0, 12), goals: { targetWeight: 180 } }).walkDelta, 1); // under 2 weeks
  assert.equal(run({ body: weighIns(0), goals: { targetWeight: 180 }, done: 2 }).walkDelta, 0);
});

test('stalled or falling strength', () => {
  const stall = run({}, [25, 25, 25, 25, 25]);
  assert.deepEqual([stall.deload, stall.rirBump, stall.walkDelta, stall.setsDelta, stall.lastDeload], [true, 1, 0, 0, 6]);
  // Not again straight after a lighter week.
  assert.equal(run({ previousPlan: { ...previous, adapt: { lastDeload: 4 } } }, [25, 25, 25, 25, 25]).deload, false);
  const down = run({}, [30, 30, 20]);
  assert.deepEqual([down.setsDelta, down.walkDelta, down.deload], [0, 0, false]);
  const l = lifts([30, 30, 20]);
  l.sessions.at(-1).lighter = true; // a lighter day is not a drop in strength
  assert.equal(liftingTrend(l.sessions, l.sets, today), 'flat');
});

test('soreness, poor sleep or low mood never add work, several bad days give a lighter week', () => {
  for (const day of [{ sore: true }, { sleep: 2, feel: 4 }, { sleep: 4, feel: 2 }]) {
    const r = run({ daily: [{ date: ago(1), ...day }], body: weighIns(0), goals: { targetWeight: 180 } });
    assert.ok(r.setsDelta <= 0 && r.walkDelta <= 0, JSON.stringify(day));
    assert.equal(r.deload, false);
  }
  const r = run({ daily: [1, 2, 3].map((n) => ({ date: ago(n), sleep: 1, feel: 2, sore: true })) });
  assert.deepEqual([r.deload, r.setsDelta, r.walkDelta], [true, 0, 0]);
  says(r, /lighter week/);
});

test('plenty of cardio holds the walk, and time off eases back in', () => {
  assert.equal(run({ cardio: [{ date: ago(2), minutes: 160, effort: 'easy' }] }).walkDelta, 0);
  assert.equal(run({ cardio: [1, 2, 3].map((n) => ({ date: ago(n), minutes: 10, effort: 'hard' })) }).walkDelta, 0);
  const back = run({ previousPlan: { ...previous, weekIndex: 2, baseSets: 4 } });
  assert.deepEqual([back.setsDelta, back.walkDelta, back.rirBump], [-2, 0, 1]);
});

test('the week generator applies the result within safe limits', () => {
  const long = { ...profile, minutes: 120 }; // no trimming to fit the time
  const build = (adapt, prev = previous) => generateWeek({ profile: long, weekIndex: 6, previousPlan: prev, adapt });
  const up = build({ setsDelta: 1, walkDelta: 9 });
  assert.deepEqual([up.mainSets, up.walkMinutes, up.days[0].exercises[0].sets], [4, 14, 4]);
  assert.equal(build({ setsDelta: 5, walkDelta: 2 }, { ...previous, baseSets: 4, walkMinutes: 24 }).walkMinutes, 25);
  assert.equal(build({ setsDelta: 5 }, { ...previous, baseSets: 4 }).mainSets, 4);
  assert.equal(build({ setsDelta: -3, walkDelta: 0 }).mainSets, 2);
  const light = build({ setsDelta: 0, walkDelta: 0, rirBump: 1, deload: true });
  assert.deepEqual([light.mainSets, light.baseSets, light.days[0].exercises[0].rir], [2, 3, '3 to 4']);
  assert.equal(generateWeek({ profile: long, weekIndex: 7, previousPlan: light, adapt: { setsDelta: 0, walkDelta: 0 } }).mainSets, 3);
  // A row saved before this had no adapt or baseSets.
  assert.equal(build({ setsDelta: 0, walkDelta: 0 }, { id: 'week-5', weekIndex: 5, mainSets: 3, walkMinutes: 10, days: [] }).mainSets, 3);
});

test('home and gym swaps respect every protect mix for 16 weeks', () => {
  const areas = ['shoulder', 'knee', 'lower back'];
  for (let mask = 0; mask < 8; mask++) {
    const p = { ...profile, protect: areas.filter((_, i) => mask & (1 << i)) };
    const gym = { ...p, equipment: [...p.equipment, 'gym'] };
    for (let w = 0; w < 16; w++) {
      const plan = generateWeek({ profile: p, weekIndex: w });
      const before = JSON.stringify(plan);
      plan.days.forEach((day, i) => {
        const opts = { block: Math.floor(w / 4), type: i % 2 };
        const there = placeDay(day, day, 'gym', p, opts);
        const ids = there.exercises.map((e) => e.exId);
        assert.equal(new Set(ids).size, ids.length);
        assert.deepEqual(ids.map(slotOf), day.exercises.map((e) => slotOf(e.exId)));
        assert.ok(ids.every((id) => allowed(id, gym)), ids.join());
        assert.ok(ids.some((id) => byId[id].machine), ids.join());
        assert.deepEqual(there.exercises.map((e) => e.sets), day.exercises.map((e) => e.sets));
        assert.deepEqual(placeDay(there, day, 'home', p, opts), day);
        for (const id of ids) for (const o of swapOptions(id, 'gym', p, ids)) assert.ok(allowed(o, gym) && !ids.includes(o));
        for (const e of day.exercises) assert.ok(swapOptions(e.exId, 'home', p).every((o) => allowed(o, p) && !byId[o].machine));
      });
      assert.equal(JSON.stringify(plan), before);
    }
  }
  assert.ok(!EXERCISES.some((e) => /overhead|shoulder press|dip/i.test(e.name)));
  for (const e of EXERCISES.filter((x) => x.machine)) for (const s of ['relaxation', 'tension']) assert.ok(existsSync(`assets/ex/${e.img}-${s}.svg`), e.id);
});

test('swaps keep saved moves and fix the rep range', () => {
  const day = generateWeek({ profile, weekIndex: 0 }).days[0];
  const first = day.exercises[0].exId;
  assert.equal(placeDay(day, day, 'gym', profile, {}, [first]).exercises[0].exId, first);
  const core = day.exercises.at(-1).exId;
  assert.equal(swapExercise(day, core, 'side-plank').exercises.at(-1).repMax, 30);
});

test('readiness, lighter day and lighter weights', () => {
  assert.equal(readiness(undefined), null);
  assert.equal(readiness({ sleep: 4 }), null);
  assert.equal(readiness({ sleep: 4, feel: 4, sore: false }).level, 'go');
  assert.equal(readiness({ sleep: 4, feel: 4, sore: true }).level, 'lighter');
  assert.equal(readiness({ sleep: 2, feel: 4 }).level, 'lighter');
  assert.equal(readiness({ sleep: 1, feel: 1 }).level, 'recover');
  const day = generateWeek({ profile, weekIndex: 0 }).days[0];
  assert.deepEqual(lightenDay(day).exercises.map((e) => e.sets), [1, 1, 1, 1, 2, 2]);
  assert.deepEqual(lightenDay(lightenDay(day)).exercises[0].sets, 1);
  assert.deepEqual([lighterWeight(50), lighterWeight(20), lighterWeight(5), lighterWeight(0), lighterWeight(100, 10)], [45, 15, 5, 0, 90]);
  const sessions = [{ id: 'a', startedAt: 1 }, { id: 'b', startedAt: 2, lighter: true }];
  const sets = [{ sessionId: 'a', exId: 'flat-press', n: 1, weight: 40, reps: 10, rir: 3 }, { sessionId: 'b', exId: 'flat-press', n: 1, weight: 35, reps: 10, rir: 4 }];
  assert.equal(currentWeight('flat-press', sessions, sets, null, { repMin: 8, repMax: 12 }).weight, 40);
});

test('distance is stored in miles and shown in km unless miles is chosen', () => {
  assert.equal(toStored(5, 'kmh'), 3.1069);
  assert.equal(toShown(3.1069, 'kmh'), 5);
  assert.equal(toShown(toStored(1.2, 'mph'), 'mph'), 1.2);
  assert.deepEqual([toShown(null, 'kmh'), toStored(null, 'mph')], [null, null]);
});

test('cardio is only compared with similar sessions, and only on numbers both have', () => {
  const walk = (date, more) => ({ id: date, date, at: 0, kind: 'walk', effort: 'easy', minutes: 20, distance: null, avgHr: null, ...more });
  const old = walk('2030-01-01', { avgHr: 120, speed: 3 });
  const now = walk('2030-01-08', { minutes: 25, avgHr: 114, speed: 3.2 });
  assert.deepEqual(improvements(now, old), ['5 min longer', 'faster', 'heart rate 6 lower']);
  assert.deepEqual(improvements(walk('2030-01-08', { speed: 3.2 }), walk('2030-01-01', { avgHr: 120 })), []);
  assert.deepEqual(improvements(walk('2030-01-08', { avgHr: 100, speed: 2 }), old), []);
  assert.deepEqual(improvements(walk('2030-01-08', { distance: 1.2 }), walk('2030-01-01', { distance: 1 })), ['faster']);
  assert.ok(!comparable(old, walk('2030-01-02', { kind: 'run' })));
  assert.ok(!comparable(old, walk('2030-01-02', { effort: 'hard' })));
  assert.ok(!comparable(walk('a', { rpe: 3 }), walk('b', { rpe: 6 })));
  assert.deepEqual(earlierLike([now, old, walk('2030-01-09')], now), [old]);
});
