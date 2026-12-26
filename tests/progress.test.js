import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMeasure, mergeBody, smoothed, e1rm, strengthHistory } from '../src/progress-math.js';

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
