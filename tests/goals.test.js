import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalProgress, weekSummary, monthRecap, monthsWithData, monthEnd, periodOf, shiftPeriod, periodsWithData, buildReport, reportText, logSignature, plannedBetween } from '../src/reports.js';
import { goalState, goalValue, estimateDate, GOAL_KINDS } from '../src/performance.js';
import { byId } from '../src/exercises.js';
import { addDays } from '../src/generator.js';

const empty = () => ({ kv: [], plans: [], sessions: [], sets: [], body: [], food: [], cardio: [], daily: [], photos: [], reports: [] });
const weigh = (date, weight, waist = null) => ({ id: date, date, weight, waist });
const series = (from, weights, every = 4) => weights.map((w, i) => weigh(addDays(from, i * every), w));
let n = 0;
function workout(data, date, weight = 20, reps = 10, exId = 'flat-press') {
  const id = `s${n++}`;
  data.sessions.push({ id, date, status: 'done', startedAt: n });
  data.sets.push({ id: `${id}|${exId}|1`, sessionId: id, exId, n: 1, weight, reps, rir: 2 });
}
const profile = (startDate) => ({ key: 'profile', value: { startDate, daysPerWeek: 2 } });
const plan = (startDate) => ({ startDate, days: [{ date: startDate }, { date: addDays(startDate, 3) }] });

test('goal with no logs, no goal, and one log', () => {
  assert.equal(goalProgress(undefined, [], '2031-01-01'), null);
  const goals = { targetDate: '2031-03-01', targetWeight: 180, setAt: '2031-01-01' };
  const none = goalProgress(goals, [], '2031-01-01');
  assert.equal(none.daysLeft, 59);
  assert.deepEqual([none.weight.start, none.weight.percent, none.weight.status], [null, null, 'nodata']);
  const one = goalProgress(goals, [weigh('2031-01-01', 190)], '2031-01-01').weight;
  assert.deepEqual([one.start, one.now, one.percent, one.status, one.date], [190, 190, 0, 'nodata', null]);
});

test('start is the log closest to the day the goal was set', () => {
  const goals = { targetWeight: 180, targetWaist: 30, setAt: '2031-01-10' };
  const body = [weigh('2030-12-01', 220), weigh('2031-01-09', 200, 36), weigh('2031-01-11', 198, 35), weigh('2031-02-01', 189, 33)];
  const p = goalProgress(goals, body, '2031-02-01');
  assert.equal(p.daysLeft, null);
  assert.deepEqual([p.weight.start, p.weight.now, p.weight.percent], [198, 189, 50]);
  assert.deepEqual([p.waist.start, p.waist.percent], [35, 40]);
});

test('projection, wrong direction, holding steady and reached', () => {
  const goals = { targetDate: '2031-12-01', targetWeight: 180, setAt: '2031-01-01' };
  const run = (weights) => goalProgress(goals, series('2031-01-01', weights), '2031-01-13').weight;
  const down = run([200, 199.5, 199, 198.5]);
  assert.equal(down.status, 'onpace');
  assert.ok(down.date > '2031-05-01' && down.date < '2031-06-30', down.date);
  assert.equal(down.fastTrend, false);
  assert.equal(run([200, 201, 202, 203]).status, 'wrong');
  assert.equal(run([200, 200, 200, 200]).status, 'flat');
  assert.deepEqual([run([200, 199.9, 199.8, 199.7]).status, run([200, 199.9, 199.8, 199.7]).date], ['far', null]);
  assert.equal(run([200, 190, 185, 180]).status, 'reached');
  assert.equal(run([200, 190, 185, 180]).percent, 100);
  assert.equal(run([200, 197, 194, 191]).fastTrend, true);
});

test('a goal to gain weight works the other way round', () => {
  const goals = { targetWeight: 160, setAt: '2031-01-01' };
  const w = goalProgress(goals, series('2031-01-01', [150, 150.5, 151, 151.5]), '2031-01-13').weight;
  assert.deepEqual([w.status, w.percent, w.tooFast], ['onpace', 15, null]);
});

test('a too fast goal gets a realistic number', () => {
  const goals = { targetDate: '2031-01-29', targetWeight: 180, setAt: '2031-01-01' };
  const w = goalProgress(goals, [weigh('2031-01-01', 200)], '2031-01-01').weight;
  assert.deepEqual(w.tooFast, { suggest: 194 });
  const slow = goalProgress({ ...goals, targetDate: '2031-12-31' }, [weigh('2031-01-01', 200)], '2031-01-01').weight;
  assert.equal(slow.tooFast, null);
  assert.equal(goalProgress(goals, [weigh('2031-01-01', 200)], '2031-02-10').weight.tooFast, null);
});

test('days left counts leap days', () => {
  assert.equal(goalProgress({ targetDate: '2032-03-01' }, [], '2032-02-28').daysLeft, 2);
  assert.equal(goalProgress({ targetDate: '2031-03-01' }, [], '2031-02-28').daysLeft, 1);
  assert.equal(monthEnd('2032-02'), '2032-02-29');
  assert.equal(monthEnd('2031-02'), '2031-02-28');
  assert.equal(monthEnd('2031-12'), '2031-12-31');
});

test('an empty week says so and suggests a start', () => {
  const s = weekSummary(empty(), plan('2031-01-06'), '2031-01-12');
  assert.deepEqual([s.workouts, s.planned, s.weight, s.weightChange, s.kcal, s.sleep, s.best, s.good], [0, 2, null, null, null, null, null, null]);
  assert.match(s.focus, /one workout/);
});

test('a week summary uses only its own days', () => {
  const d = empty();
  workout(d, '2030-12-31', 20);
  workout(d, '2031-01-06', 25);
  workout(d, '2031-01-12', 25, 12);
  workout(d, '2031-01-13', 50);
  d.body = [weigh('2031-01-01', 201), weigh('2031-01-07', 200), weigh('2031-01-10', 199)];
  d.food = [{ date: '2031-01-07', kcal: 1000, protein: 80 }, { date: '2031-01-07', kcal: 500, protein: 20 }, { date: '2031-01-08', kcal: 2500, protein: 100 }, { date: '2031-01-12', kcal: 10, protein: 1 }];
  d.cardio = [{ date: '2031-01-08', minutes: 20 }, { date: '2031-01-05', minutes: 99 }];
  d.daily = [{ date: '2031-01-08', sleep: 4, feel: null }, { date: '2031-01-09', sleep: 3, feel: 5 }];
  d.reports = [{ id: 'checkin-2031-01-06', energy: 3, hunger: 3, stress: 3 }];
  const s = weekSummary(d, plan('2031-01-06'), '2031-01-12');
  assert.deepEqual([s.workouts, s.sets, s.cardio, s.weight, s.weightChange], [2, 2, 20, 199.5, -1.5]);
  assert.deepEqual([s.kcal, s.protein, s.sleep, s.feel], [2000, 100, 3.5, 5]);
  assert.deepEqual([s.best.name.length > 0, s.best.weight, s.checkin.energy], [true, 5, 3]);
  assert.equal(s.good, 'You did every planned workout.');
});

test('a fast weekly drop is never praised', () => {
  const d = empty();
  workout(d, '2031-01-06');
  workout(d, '2031-01-09');
  d.body = [weigh('2030-12-31', 200), weigh('2031-01-02', 200), weigh('2031-01-07', 193), weigh('2031-01-09', 193)];
  assert.match(weekSummary(d, plan('2031-01-06'), '2031-01-12').focus, /dropped fast/);
});

test('month recap: boundaries, comparison, strength, streak and XP', () => {
  const d = empty();
  d.kv = [profile('2031-01-06')];
  workout(d, '2031-01-06', 20);
  workout(d, '2031-01-09', 20);
  workout(d, '2031-01-31', 25); // last day of January
  workout(d, '2031-02-01', 30); // first day of February
  for (const day of ['2031-02-03', '2031-02-06', '2031-02-10', '2031-02-13']) workout(d, day, 30);
  workout(d, '2031-02-10', 0, 8, 'push-up');
  workout(d, '2031-02-13', 0, 12, 'push-up');
  d.body = [weigh('2031-01-10', 200), weigh('2031-02-10', 198)];
  d.photos = [{ id: 'a', date: '2031-01-07', at: 1 }, { id: 'b', date: '2031-02-07', at: 2 }, { id: 'c', date: '2031-03-07', at: 3 }];
  const r = monthRecap(d, '2031-02', '2031-02-14');
  assert.deepEqual([r.soFar, r.workouts, r.before.workouts, r.weightChange], [true, 7, 3, -2]);
  assert.equal(r.xp, 7 * 105);
  const press = r.lifts.find((l) => l.exId === 'flat-press');
  assert.deepEqual([press.weight, press.since], [5, 'month']);
  const push = r.lifts.find((l) => l.exId === 'push-up');
  assert.deepEqual([push.reps, push.since], [4, 'first']);
  assert.equal(r.planned, 4);
  assert.equal(r.consistency, 100);
  assert.equal(r.streak, 3); // weeks of Jan 27, Feb 3 and Feb 10; the empty week before broke the run
  assert.equal(r.bars.reduce((s, b) => s + b.workouts, 0), 7);
  assert.equal(r.bars[0].from, '2031-02-01');
  assert.deepEqual(r.photos.map((p) => p.id), ['a', 'b']);
  const jan = monthRecap(d, '2031-01', '2031-02-14');
  assert.deepEqual([jan.soFar, jan.before, jan.workouts, jan.photos], [false, null, 3, null]);
});

test('month recap on empty data and a leap February', () => {
  const r = monthRecap(empty(), '2032-02', '2032-03-05');
  assert.deepEqual([r.workouts, r.consistency, r.streak, r.xp, r.weight, r.goal, r.photos], [0, null, 0, 0, null, null, null]);
  const d = empty();
  d.kv = [profile('2032-02-02')];
  workout(d, '2032-02-29');
  workout(d, '2032-03-01');
  assert.equal(monthRecap(d, '2032-02', '2032-03-05').workouts, 1);
  assert.deepEqual(monthsWithData(d, '2032-03-05'), ['2032-03', '2032-02']);
  assert.deepEqual(monthsWithData(empty(), '2032-03-05'), []);
});

// ---------- goal list ----------
const item = (kind, target, extra = {}) => ({ id: 'g', kind, target, start: null, setAt: '2031-01-01', ...extra });

test('a goal without data shows nothing, never 0', () => {
  for (const kind of Object.keys(GOAL_KINDS)) {
    const s = goalState(item(kind, 10, { exId: 'flat-press' }), empty(), byId, '2031-03-01');
    assert.deepEqual([s.now, s.percent, s.eta, s.change, s.history.length], [null, null, null, null, 0], kind);
    assert.ok(s.milestones.every((m) => !m.done));
  }
});

test('lift goal: start, progress, milestones and an estimate from real workouts', () => {
  const d = empty();
  [20, 25, 30, 35, 40].forEach((w, i) => workout(d, addDays('2031-01-01', i * 7), w));
  const s = goalState(item('lift', 60, { exId: 'flat-press', start: 20 }), d, byId, '2031-01-29');
  assert.deepEqual([s.start, s.now, s.percent, s.reached], [20, 40, 50, false]);
  assert.deepEqual(s.milestones.map((m) => m.done), [true, true, false, false]);
  assert.equal(s.eta, '2031-02-26'); // 5 lb a week, 20 lb to go
  assert.equal(goalState(item('lift', 40, { exId: 'flat-press', start: 20 }), d, byId, '2031-01-29').percent, 100);
});

test('no date estimate from 3 points, a short stretch or the wrong direction', () => {
  const pts = (values, gap) => values.map((value, i) => ({ date: addDays('2031-01-01', i * gap), value }));
  assert.equal(estimateDate(pts([1, 2, 3], 14), 10, 3, '2031-02-01'), null);
  assert.equal(estimateDate(pts([1, 2, 3, 4], 3), 10, 4, '2031-02-01'), null);
  assert.equal(estimateDate(pts([4, 3, 2, 1], 7), 10, 1, '2031-02-01'), null);
  assert.equal(estimateDate(pts([1, 2, 3, 4], 7), 6, 4, '2031-01-22'), '2031-02-05');
});

test('habit goals use the last 7 days of real rows', () => {
  const d = empty();
  d.health = [{ date: '2031-02-01', steps: 6000, sleepHours: 7 }, { date: '2031-02-02', steps: 8000, sleepHours: 8 }, { date: '2031-02-03', steps: 500, sleepHours: null }, { date: '2031-01-01', steps: 100, sleepHours: 3 }];
  d.food = [{ date: '2031-02-02', protein: 60 }, { date: '2031-02-02', protein: 40 }, { date: '2031-02-03', protein: 5 }];
  d.cardio = [{ date: '2031-02-01', minutes: 20 }, { date: '2031-02-03', minutes: 10 }];
  workout(d, '2031-02-02');
  const now = (kind) => goalValue(item(kind, 1), d, byId, '2031-02-03');
  assert.deepEqual(['steps', 'sleep', 'protein', 'cardio', 'workouts'].map(now), [7000, 7.5, 100, 30, 1]);
  assert.equal(goalState(item('steps', 10000), d, byId, '2031-02-03').percent, 70);
});

test('a weight goal can go down', () => {
  const d = empty();
  d.body = series('2031-01-01', [200, 198, 196, 194, 192], 7);
  const s = goalState(item('weight', 180, { start: 200 }), d, byId, '2031-01-29');
  assert.deepEqual([s.percent, s.reached, s.change], [40, false, -8]);
  assert.ok(s.eta > '2031-02-20' && s.eta < '2031-05-01', s.eta);
});

// ---------- reports ----------
test('report periods and their neighbours', () => {
  const data = { kv: [profile('2031-01-08')], body: [weigh('2030-11-02', 200)] };
  const p = (kind, date) => { const x = periodOf(kind, date, data, '2031-05-20'); return [x.start, x.end]; };
  assert.deepEqual(p('week', '2031-01-16'), ['2031-01-15', '2031-01-21']);
  assert.deepEqual(p('week', '2031-01-07'), ['2031-01-01', '2031-01-07']);
  assert.deepEqual(p('month', '2032-02-10'), ['2032-02-01', '2032-02-29']);
  assert.deepEqual(p('quarter', '2031-05-20'), ['2031-04-01', '2031-06-30']);
  assert.deepEqual(p('half', '2031-08-01'), ['2031-07-01', '2031-12-31']);
  assert.deepEqual(p('year', '2031-08-01'), ['2031-01-01', '2031-12-31']);
  assert.deepEqual(p('all', '2031-05-20'), ['2030-11-02', '2031-05-20']);
  assert.equal(shiftPeriod(periodOf('month', '2031-01-15'), -1).start, '2030-12-01');
  assert.equal(shiftPeriod(periodOf('quarter', '2031-11-15'), 1).start, '2032-01-01');
  assert.deepEqual(shiftPeriod({ kind: 'custom', start: '2031-01-11', end: '2031-01-20' }, -1), { kind: 'custom', start: '2031-01-01', end: '2031-01-10' });
  assert.equal(shiftPeriod(periodOf('all', '2031-01-01', data), -1), null);
  assert.deepEqual(periodsWithData(data, 'month', '2031-05-20').map((x) => x.start), ['2030-11-01']);
  assert.deepEqual(periodsWithData(empty(), 'month', '2031-05-20'), []);
});

const rowsOf = (report) => Object.fromEntries(report.sections.flatMap((s) => s.rows.map(([label, value, delta]) => [`${s.title}/${label}`, [value, delta]])));

test('an empty report says nothing instead of 0', () => {
  const r = buildReport(empty(), periodOf('month', '2031-02-01'), '2031-03-05');
  assert.equal(r.empty, true);
  const rows = rowsOf(r);
  for (const key of ['Training/Workouts done', 'Training/Total volume', 'Body/Average weight', 'Food/Average calories', 'Activity and recovery/Average daily steps', 'Cardio/Cardio minutes']) {
    assert.deepEqual(rows[key], key === 'Training/Workouts done' ? ['0', null] : [null, null], key);
  }
  assert.match(reportText(r, 'Report'), /Average calories: Not enough data yet/);
});

test('a report compares with the period before', () => {
  const d = empty();
  d.kv = [profile('2031-01-06')];
  workout(d, '2031-01-07', 20);
  workout(d, '2031-01-14', 25);
  workout(d, '2031-01-17', 25);
  d.body = [weigh('2031-01-07', 200, 40), weigh('2031-01-14', 198, 39)];
  d.health = [{ date: '2031-01-08', steps: 5000, sleepHours: 7 }, { date: '2031-01-15', steps: 6000, sleepHours: 6.5 }];
  const rows = rowsOf(buildReport(d, periodOf('week', '2031-01-14', d), '2031-01-22'));
  assert.deepEqual(rows['Training/Workouts done'], ['2', '+1']);
  assert.deepEqual(rows['Training/Planned workouts'], ['2', null]);
  assert.deepEqual(rows['Strength, top sets/Dumbbell bench press, palms in'], ['25 lb', '+5 lb']);
  assert.deepEqual(rows['Personal bests/Dumbbell bench press, palms in'], ['25 lb × 10', null]);
  assert.deepEqual(rows['Body/Average weight'], ['198 lb', '-2 lb']);
  assert.deepEqual(rows['Body/Waist'], ['39 in', '-1 in']);
  assert.deepEqual(rows['Activity and recovery/Average daily steps'], ['6,000', '+1,000']);
  assert.deepEqual(rows['Activity and recovery/Average sleep'], ['6.5 h', '-0.5 h']);
  assert.equal(plannedBetween(d, '2031-01-13', '2031-01-19', '2031-01-22'), 2);
});

test('the log fingerprint changes only when logs in the period change', () => {
  const d = empty();
  workout(d, '2031-01-07', 20);
  const mark = () => logSignature(d, '2031-01-06', '2031-01-12');
  const first = mark();
  d.body.push(weigh('2031-02-01', 190));
  assert.equal(mark(), first);
  d.sets[0].weight = 25;
  assert.notEqual(mark(), first);
});
