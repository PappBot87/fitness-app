// One test for each fault found in the independent review, so none of them comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentWeight, nextWeight, afterBreak } from '../src/progression.js';
import { generateWeek, DEFAULT_PROFILE, addDays } from '../src/generator.js';
import { estimateMinutes, idleGap, elapsedMs } from '../src/workout-math.js';
import { validateBackup } from '../src/backup.js';
import { buildReport, periodOf } from '../src/reports.js';
import { compare } from '../src/weight-math.js';
import { dailyTarget } from '../src/nutrition.js';
import { proposeChanges } from '../src/coach.js';
import { byId } from '../src/exercises.js';
import { sample } from './sample.js';
import { STORES } from '../src/db.js';

const DAY = 864e5;
const NOW = Date.UTC(2026, 5, 30);
const rules = { repMin: 8, repMax: 12, step: 5, max: 90, now: NOW };
const session = (id, ago, extra = {}) => ({ id, status: 'done', startedAt: NOW - ago * DAY, ...extra });
const set = (sessionId, weight, reps, rir, extra = {}) => ({ id: `${sessionId}|flat-press|1`, sessionId, exId: 'flat-press', n: 1, weight, reps, rir, ...extra });
const next = (sessions, sets, o = rules) => currentWeight('flat-press', sessions, sets, null, o);

test('pain on a lighter day, or before any set, lowers the next weight', () => {
  const easy = [session('a', 7), session('b', 2, { lighter: true, pain: { 'flat-press': { level: 3 } } })];
  assert.equal(next(easy, [set('a', 50, 12, 3), set('b', 45, 10, 3)]).weight, 40);
  assert.equal(next([easy[0], { ...easy[1], lighter: false }], [set('a', 50, 12, 3)]).weight, 45);
  // A pain-free lighter day does not wipe out pain from the last normal one.
  assert.equal(next([session('a', 7, { pain: { 'flat-press': { level: 2 } } }), session('b', 2, { lighter: true })], [set('a', 50, 12, 3), set('b', 40, 10, 3)]).weight, 35);
});

test('a long break lowers the weight and never raises it', () => {
  const after = (days) => next([session('a', days)], [set('a', 50, 12, 4)]).weight;
  assert.deepEqual([3, 14, 28, 70, 365].map(after), [55, 50, 45, 40, 35]);
  assert.equal(afterBreak(5, 400), 5);
});

test('reps left matters at the top of the range, and a new rep range is not a failure', () => {
  assert.match(nextWeight([set('a', 50, 20, null)], rules).why, /how many reps you had left/);
  const block = { ...rules, repMin: 10, repMax: 15 };
  const w = nextWeight([set('a', 50, 9, 2, { targetMin: 8 })], block);
  assert.equal(w.weight, 45);
  assert.doesNotMatch(w.why, /hard/);
});

test('every plan fits the chosen minutes', () => {
  for (const minutes of [30, 40, 50, 60]) for (const focus of ['base', 'strength', 'muscle', 'cardio']) {
    let previousPlan = null;
    for (let weekIndex = 0; weekIndex < 20; weekIndex++) {
      const plan = generateWeek({ profile: { ...DEFAULT_PROFILE, startDate: '2026-01-04', minutes }, weekIndex, previousPlan, focus, adapt: { setsDelta: 1, walkDelta: 1, restWalks: 0 } });
      for (const d of plan.days) assert.ok(estimateMinutes(d) <= minutes + 5, `${minutes} ${focus} week ${weekIndex}: ${estimateMinutes(d)}`);
      assert.ok(plan.mainSets >= 2 && plan.walkMinutes >= 8);
      previousPlan = plan;
    }
  }
});

test('a workout left open overnight does not count the night', () => {
  const s = { id: 's', startedAt: 0, touchedAt: 40 * 60000 };
  const sets = [{ sessionId: 's', at: 45 * 60000 }];
  assert.equal(idleGap(s, sets, 70 * 60000), 0);
  const now = 20 * 3600000;
  assert.equal(elapsedMs({ ...s, pausedMs: idleGap(s, sets, now) }, now), 45 * 60000);
});

test('a backup with an unusable row is refused, a real one is accepted', () => {
  const data = sample({ days: 30, today: '2026-06-30' });
  const stores = Object.fromEntries(STORES.map((s) => [s, data[s] || []]));
  const file = (over) => ({ app: 'fitness-app', schema: 4, stores: { ...stores, ...over } });
  assert.ok(validateBackup(file(), 4));
  for (const over of [{ plans: [{ id: 'week-4' }] }, { sets: [{ id: 'x' }] }, { food: [{ id: 'x', date: '2026-06-30' }] }, { sessions: [{ id: 's', date: '2026-06-30', startedAt: 1, status: 'done' }] }]) {
    assert.throws(() => validateBackup(file(over), 4), /damaged/);
  }
});

test('unknown protein is left out, never counted as zero', () => {
  const today = '2026-06-30';
  const food = [[-2, 100], [-2, null], [-3, 120], [-4, 80]].map(([d, protein], i) => ({ id: `f${i}`, date: addDays(today, d), kcal: 900, protein }));
  const report = buildReport({ food, kv: [], sessions: [], sets: [] }, periodOf('month', today, {}, today), today);
  assert.equal(report.sections.find((x) => x.title === 'Food').rows.find(([l]) => l === 'Average protein')[1], '100 g');
  assert.deepEqual(compare({ days: [], food, exercises: byId, proteinTarget: 100 }, addDays(today, -4), today, today).protein, { hit: 1, of: 2 });
});

test('a period that is still going is compared with the same number of days', () => {
  const today = '2026-06-02';
  const done = (date) => ({ id: date, date, status: 'done', startedAt: Date.parse(date), finishedAt: Date.parse(date) + 3e6 });
  const data = { sessions: ['2026-05-01', '2026-05-20', '2026-05-25', '2026-06-01'].map(done), sets: [], kv: [], cardio: [{ id: 'c', date: today, minutes: 30, distance: 5 / 1.609344 }] };
  const rows = Object.fromEntries(buildReport(data, periodOf('month', today, {}, today), today).sections.flatMap((s) => s.rows).map(([l, ...r]) => [l, r]));
  assert.deepEqual(rows['Workouts done'], ['1', 'Same']);
  assert.equal(rows.Distance[0], '5 km');
  assert.ok(rows['Planned so far']);
});

test('no weight-loss target for someone already underweight', () => {
  const t = dailyTarget({ sex: 'female', birthYear: 1990, heightIn: 66, activity: 'light', pace: 'steady' }, [{ date: '2026-06-30', weight: 100 }], '2026-06-30');
  assert.ok(t.kcal >= t.maintenance);
});

test('a block change blocked by a lighter week is offered the week after', () => {
  const profile = { ...DEFAULT_PROFILE, startDate: '2026-01-04', objective: 'strength' };
  const ask = (weekIndex, deload, log = []) => {
    const previousPlan = generateWeek({ profile, weekIndex: weekIndex - 1 });
    const adapt = { setsDelta: 0, walkDelta: 0, restWalks: 2, deload, reasons: [] };
    return proposeChanges({ profile, today: addDays(profile.startDate, weekIndex * 7), weekIndex, previousPlan, adapt, plan: generateWeek({ profile, weekIndex, previousPlan, adapt }), data: { sessions: [], sets: [], body: [], daily: [] }, log }).find((c) => c.key === 'focus');
  };
  assert.equal(ask(4, true), undefined);
  assert.match(ask(5, false).what, /next 3 weeks/);
  assert.equal(ask(5, false, [{ key: 'focus', weekIndex: 4, status: 'declined' }]), undefined);
});

test('a sore move is replaced by a similar one, or left out when there is none', () => {
  const make = (exId, protect = []) => {
    const profile = { ...DEFAULT_PROFILE, startDate: '2026-01-04', protect };
    const weekIndex = 6;
    const today = addDays(profile.startDate, 42);
    const previousPlan = generateWeek({ profile, weekIndex: 5 });
    const adapt = { setsDelta: 0, walkDelta: 0, restWalks: 2, reasons: [] };
    const plan = generateWeek({ profile, weekIndex, previousPlan, adapt });
    assert.ok(plan.days.some((d) => d.exercises.some((x) => x.exId === exId)), `${exId} is in the plan`);
    const sessions = [3, 6].map((ago) => ({ id: `s${ago}`, status: 'done', date: addDays(today, -ago), startedAt: Date.parse(addDays(today, -ago)), pain: { [exId]: { level: 2 } } }));
    const sets = sessions.map((s) => ({ sessionId: s.id, exId, weight: 30, reps: 10, rir: 2 }));
    const c = proposeChanges({ profile, today, weekIndex, previousPlan, adapt, plan, data: { sessions, sets, body: [], daily: [] }, log: [] }).find((x) => x.key === `swap:${exId}`);
    return { c, days: generateWeek({ profile, weekIndex, previousPlan, adapt, swaps: { [exId]: c.to } }).days };
  };
  for (const [exId, protect] of [['incline-press', ['shoulder']], ['db-squat', []], ['db-deadlift', []]]) {
    const { c, days } = make(exId, protect);
    assert.ok(c?.auto && c.to, exId);
    assert.ok(days.every((d) => d.exercises.every((x) => x.exId !== exId) && new Set(d.exercises.map((x) => x.exId)).size === d.exercises.length), exId);
  }
  const row = make('one-arm-row');
  assert.equal(row.c.to, null);
  assert.ok(row.days.every((d) => d.exercises.length >= 4 && d.exercises.every((x) => x.exId !== 'one-arm-row')));
});

test('a lighter week never adds sets, and trimming is explained by the plan', () => {
  const profile = { ...DEFAULT_PROFILE, startDate: '2026-01-04' };
  const adapt = { setsDelta: 0, walkDelta: 0, restWalks: 2, reasons: [] };
  const previousPlan = { id: 'week-7', weekIndex: 7, baseSets: 3, mainSets: 3, walkMinutes: 18, days: [] };
  const normal = generateWeek({ profile, weekIndex: 8, previousPlan, adapt });
  const light = generateWeek({ profile, weekIndex: 8, previousPlan, adapt: { ...adapt, deload: true } });
  light.days.forEach((d, i) => d.exercises.forEach((x, k) => assert.ok(x.sets <= normal.days[i].exercises[k].sets)));
  assert.equal(light.baseSets, normal.baseSets);
  assert.ok(normal.fit.walk && normal.fit.small);
  // A shorter workout chosen in Settings is not presented as a coaching change.
  const short = generateWeek({ profile: { ...profile, minutes: 30 }, weekIndex: 8, previousPlan, adapt });
  assert.ok(short.fit.sets);
  assert.deepEqual(proposeChanges({ profile: { ...profile, minutes: 30 }, today: short.startDate, weekIndex: 8, previousPlan: { ...previousPlan, days: normal.days, focus: 'muscle' }, adapt, plan: short, data: { sessions: [], sets: [], body: [], daily: [] }, log: [{ key: 'focus', weekIndex: 8, status: 'declined' }] }).filter((c) => c.key === 'sets'), []);
});
