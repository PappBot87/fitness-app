import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMeasure, mergeBody, smoothed, e1rm, strengthHistory } from '../src/progress-math.js';
import { rangeBounds, allSeries, personalBests, stalls, trainingSummary, muscleGroup } from '../src/performance.js';
import { addDays } from '../src/generator.js';
import { EXERCISES } from '../src/exercises.js';

test('weight and waist limits', () => {
  assert.equal(readMeasure('', 'weight'), null);
  assert.equal(readMeasure('150.44', 'weight'), 150.4);
  assert.equal(readMeasure('50', 'weight'), 50);
  assert.equal(readMeasure('700', 'weight'), 700);
  for (const bad of ['49.9', '701', 'abc', '-150']) assert.equal(readMeasure(bad, 'weight'), undefined, bad);
  assert.equal(readMeasure('19', 'waist'), undefined);
  assert.equal(readMeasure('81', 'waist'), undefined);
  assert.equal(readMeasure('32', 'waist'), 32);
});

test('saving one measure keeps the other', () => {
  const first = mergeBody(undefined, '2030-01-01', { weight: 150 });
  assert.deepEqual(first, { id: '2030-01-01', date: '2030-01-01', weight: 150, waist: null });
  const second = mergeBody(first, '2030-01-01', { waist: 32 });
  assert.deepEqual([second.weight, second.waist], [150, 32]);
  const third = mergeBody(second, '2030-01-01', { weight: 151, waist: null });
  assert.deepEqual([third.weight, third.waist], [151, 32]);
});

test('the smoothed line averages the 7 days ending on each weigh-in', () => {
  const rows = [['2030-01-09', 154], ['2030-01-01', 150], ['2030-01-07', 152], ['2030-01-08', null]].map(([date, weight]) => ({ date, weight }));
  assert.deepEqual(smoothed(rows).map((p) => [p.date, p.average]), [['2030-01-01', 150], ['2030-01-07', 151], ['2030-01-09', 153]]);
  assert.deepEqual(smoothed([]), []);
});

test('estimated strength only uses sets of 1 to 12 reps', () => {
  assert.equal(e1rm(30, 6), 36);
  assert.equal(e1rm(30, 12), 42);
  assert.equal(e1rm(30, 13), null);
  assert.equal(e1rm(0, 8), null);
  assert.equal(e1rm(30, 0), null);
});

test('strength history: finished workouts only, in date order, with personal bests', () => {
  const exercises = { press: { unit: 'lb' }, plank: { unit: 'sec' }, walk: { unit: 'min' } };
  const sessions = [
    { id: 'b', status: 'done', date: '2030-01-08', startedAt: 2 },
    { id: 'a', status: 'done', date: '2030-01-01', startedAt: 1 },
    { id: 'c', status: 'active', date: '2030-01-09', startedAt: 3 },
  ];
  const set = (sessionId, exId, weight, reps) => ({ sessionId, exId, weight, reps });
  const out = strengthHistory(sessions, [
    set('a', 'press', 30, 6), set('a', 'press', 40, 20), set('b', 'press', 30, 12),
    set('c', 'press', 90, 5), set('a', 'plank', 0, 20), set('a', 'walk', 0, 4), set('a', 'gone', 5, 5),
  ], exercises);
  assert.deepEqual(out.map((h) => h.exId).sort(), ['plank', 'press']);
  const press = out.find((h) => h.exId === 'press');
  assert.equal(press.workouts, 2);
  assert.deepEqual(press.points, [{ date: '2030-01-01', value: 36 }, { date: '2030-01-08', value: 42 }]);
  assert.equal(press.best.value, 42);
  assert.deepEqual([press.heaviest.weight, press.heaviest.reps], [40, 20]);
  const plank = out.find((h) => h.exId === 'plank');
  assert.deepEqual([plank.workouts, plank.best.value, plank.heaviest], [1, 20, null]);
});

// ---------- src/performance.js ----------
const moves = { press: { unit: 'lb' }, other: { unit: 'lb' }, plank: { unit: 'sec' } };
// One finished workout with one set of `exId` on a given day.
function log(data, date, weight, reps, { exId = 'press', lighter = false, minutes = null } = {}) {
  const id = `w${data.sessions.length}`;
  const startedAt = Date.parse(`${date}T10:00:00Z`);
  data.sessions.push({ id, date, status: 'done', lighter, startedAt, finishedAt: minutes === null ? undefined : startedAt + minutes * 60000 });
  data.sets.push({ id: `${id}|${exId}|1`, sessionId: id, exId, n: 1, weight, reps });
}
const history = (rows) => {
  const data = { sessions: [], sets: [] };
  for (const [day, weight, reps, extra] of rows) log(data, addDays('2030-01-01', day), weight, reps, extra);
  return allSeries(data.sessions, data.sets, moves);
};

test('range bounds include today and handle all time and custom dates', () => {
  assert.deepEqual(rangeBounds('week', '2030-03-10'), { from: '2030-03-04', to: '2030-03-10' });
  assert.deepEqual(rangeBounds('month', '2030-03-10'), { from: '2030-02-09', to: '2030-03-10' });
  assert.equal(rangeBounds('all', '2030-03-10').from, '0000-01-01');
  assert.deepEqual(rangeBounds('custom', '2030-03-10', { from: '2030-01-01', to: '2030-01-31' }), { from: '2030-01-01', to: '2030-01-31' });
});

test('the chart shows the real top set; the estimate is kept apart', () => {
  const data = { sessions: [], sets: [] };
  log(data, '2030-01-01', 30, 10);
  data.sets.push({ id: 'x', sessionId: 'w0', exId: 'press', n: 2, weight: 35, reps: 3 }, { id: 'y', sessionId: 'w0', exId: 'press', n: 3, weight: 0, reps: 9 });
  const [w] = allSeries(data.sessions, data.sets, moves).get('press');
  assert.deepEqual([w.value, w.weight, w.reps, w.estimate], [35, 35, 3, 40]);
});

test('a first workout is not a personal best; beating it is', () => {
  const series = history([[0, 30, 8], [3, 30, 8], [6, 30, 10], [9, 35, 6], [12, 30, 12]]);
  assert.deepEqual(personalBests(series, moves).map((r) => [r.value, r.reps, r.kind]), [[35, 6, 'best'], [30, 10, 'reps']]);
  assert.deepEqual(personalBests(history([[0, 30, 8]]), moves), []);
});

test('plateau needs 4 workouts over 3 weeks with no gain', () => {
  const flat = [[0, 30, 8], [7, 30, 8], [14, 30, 8], [21, 30, 8]];
  const [found] = stalls(history(flat), moves, '2030-01-23');
  assert.deepEqual([found.kind, found.workouts, found.days, found.since], ['plateau', 4, 21, '2030-01-01']);
  assert.deepEqual(stalls(history(flat.slice(0, 3)), moves, '2030-01-23'), [], '3 workouts');
  assert.deepEqual(stalls(history([[0, 30, 8], [3, 30, 8], [6, 30, 8], [9, 30, 8]]), moves, '2030-01-11'), [], 'under 3 weeks');
  assert.deepEqual(stalls(history([...flat.slice(0, 3), [21, 30, 9]]), moves, '2030-01-23'), [], 'one more rep is a gain');
  assert.deepEqual(stalls(history(flat), moves, '2030-04-01'), [], 'a break is not a plateau');
});

test('a drop in the last 2 workouts is flagged, but lighter days are left out', () => {
  const rows = [[0, 40, 8], [7, 40, 8], [14, 30, 8], [21, 30, 8]];
  assert.equal(stalls(history(rows), moves, '2030-01-23')[0].kind, 'down');
  assert.deepEqual(stalls(history(rows.map(([d, w, r], i) => [d, w, r, { lighter: i > 1 }])), moves, '2030-01-23'), []);
});

test('training summary: time, volume and groups, with missing time as null', () => {
  const exercises = { 'flat-press': { unit: 'lb' } };
  const data = { sessions: [], sets: [], cardio: [{ date: '2030-01-02', minutes: 20 }] };
  log(data, '2030-01-02', 30, 10, { exId: 'flat-press' });
  let s = trainingSummary(data, exercises, '2030-01-01', '2030-01-07');
  assert.deepEqual([s.workouts, s.ms, s.sets, s.volume, s.cardio, s.groups], [1, null, 1, 600, 20, [['Chest', 1]]]);
  log(data, '2030-01-03', 30, 10, { exId: 'flat-press', minutes: 45 });
  s = trainingSummary(data, exercises, '2030-01-01', '2030-01-07');
  assert.equal(s.ms, 45 * 60000);
  assert.equal(trainingSummary(data, exercises, '2029-01-01', '2029-01-07').volume, null);
});

test('every exercise in the library has a muscle group', () => {
  for (const e of EXERCISES.filter((x) => ['lb', 'bw', 'sec'].includes(x.unit))) assert.notEqual(muscleGroup(e.id), 'Other', e.id);
});
