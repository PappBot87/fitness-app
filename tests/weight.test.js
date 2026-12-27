import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/generator.js';
import { readMeasure } from '../src/progress-math.js';
import { toLb, shownWeight } from '../src/units.js';
import {
  readWeight, rangeMessage, allWeighins, dayValues, averageAt, planWeighins, weightGoal, rangeDates, weightStats,
  trendText, compare, planMeasures, clearMeasures, measureChanges,
} from '../src/weight-math.js';

const w = (id, date, lb, more = {}) => ({ id, date, at: null, lb, note: '', source: 'manual', sourceId: null, ...more });
// A tiny in-memory copy of the two stores.
const apply = (data, change) => {
  for (const op of planWeighins(data, change)) {
    data[op.store] = data[op.store].filter((r) => r.id !== (op.row?.id ?? op.del));
    if (op.row) data[op.store].push(op.row);
  }
  return data;
};
const empty = () => ({ weighins: [], body: [] });

test('same-day weigh-ins are averaged into the body row, other fields kept', () => {
  const data = { weighins: [], body: [{ id: '2030-01-01', date: '2030-01-01', weight: null, waist: 30 }] };
  apply(data, { save: [w('a', '2030-01-01', 150)] });
  apply(data, { save: [w('b', '2030-01-01', 152)] });
  assert.equal(data.weighins.length, 2);
  assert.deepEqual(data.body[0], { id: '2030-01-01', date: '2030-01-01', weight: 151, waist: 30 });
  apply(data, { remove: ['a'] });
  assert.equal(data.body[0].weight, 152);
  apply(data, { remove: ['b'] });
  assert.equal(data.body[0].weight, null);
  assert.equal(data.body[0].waist, 30);
});

test('deleting the last weigh-in removes a body row that has nothing else', () => {
  const data = apply(empty(), { save: [w('a', '2030-01-01', 150)] });
  apply(data, { remove: ['a'] });
  assert.deepEqual(data, empty());
});

test('replace, move to another day, and a day that only had a body row', () => {
  const data = apply(empty(), { save: [w('a', '2030-01-01', 150)] });
  apply(data, { save: [w('b', '2030-01-01', 154)], remove: ['a'] });
  assert.deepEqual(data.weighins.map((x) => x.id), ['b']);
  apply(data, { save: [w('b', '2030-01-02', 154)] });
  assert.deepEqual(data.body.map((r) => [r.date, r.weight]), [['2030-01-02', 154]]);

  const old = { weighins: [], body: [{ id: '2030-01-05', date: '2030-01-05', weight: 150, waist: null }] };
  assert.equal(allWeighins(old.weighins, old.body).length, 1);
  apply(old, { save: [w('n', '2030-01-05', 152)] });
  assert.equal(old.weighins.length, 2);
  assert.equal(old.body[0].weight, 151);
});

test('a synced source and sourceId never adds a second row', () => {
  const synced = w('x', '2030-01-01', 150, { source: 'scale', sourceId: '77' });
  const data = apply(empty(), { save: [synced] });
  assert.equal(data.weighins[0].id, 'scale-77');
  assert.deepEqual(planWeighins(data, { save: [{ ...synced, id: 'other' }] }), []);
  apply(data, { save: [{ ...synced, id: 'again', lb: 151 }] });
  apply(data, { save: [synced, { ...synced, lb: 149 }] });
  assert.equal(data.weighins.length, 1);
  assert.equal(data.body[0].weight, 149);
});

test('kg is read, stored in lb and shown again unchanged', () => {
  for (let tenth = 300; tenth <= 2000; tenth += 7) {
    const kg = tenth / 10;
    assert.equal(shownWeight(readWeight(String(kg), 'kg'), 'kg'), String(kg));
  }
  assert.equal(readWeight('80,5', 'kg'), toLb(80.5, 'kg'));
  assert.equal(readWeight('', 'lb'), null);
  for (const bad of ['49', '701', 'abc']) assert.equal(readWeight(bad, 'lb'), undefined, bad);
  assert.equal(readWeight('22', 'kg'), undefined);
  assert.equal(rangeMessage('kg'), 'Enter a weight from 23 to 317 kg.');
});

test('the 7-day average uses only days with weigh-ins', () => {
  const days = dayValues([w('a', '2030-01-01', 150), w('b', '2030-01-01', 152), w('c', '2030-01-07', 155), w('d', '2030-01-08', 157)]);
  assert.equal(days[0].weight, 151);
  assert.equal(averageAt(days, '2030-01-07'), 153);
  assert.equal(averageAt(days, '2030-01-08'), 156);
  assert.equal(averageAt(days, '2030-02-01'), null);
});

test('stats, goal, ranges and the trend sentence', () => {
  const list = Array.from({ length: 40 }, (_, i) => w(`w${i}`, addDays('2030-01-01', i), 200 - i * 0.2));
  const body = dayValues(list);
  const today = '2030-02-09';
  const goal = weightGoal([], { targetWeight: 180, setAt: '2030-01-01' }, body);
  assert.deepEqual(goal, { target: 180, start: 200 });
  assert.equal(weightGoal([{ kind: 'weight', target: 170, start: 210 }], { targetWeight: 180 }, body).target, 170);
  assert.equal(weightGoal([], null, body), null);
  const s = weightStats(list, goal, body, today);
  assert.equal(s.first, 200);
  assert.equal(s.highest, 200);
  assert.ok(Math.abs(s.total + 7.8) < 1e-9);
  assert.ok(Math.abs(s.perWeek + 1.4) < 1e-6);
  assert.ok(Math.abs(s.month + 6) < 1e-6);
  assert.equal(s.progress, 39);
  assert.equal(weightStats([], goal, [], today), null);
  assert.equal(weightStats(list.slice(0, 2), null, body.slice(0, 2), today).month, null);
  assert.deepEqual(rangeDates('7d', body, today), { from: '2030-02-03', to: today });
  assert.equal(rangeDates('all', body, today).from, '2030-01-01');
  assert.deepEqual(rangeDates('custom', body, today, { from: '2030-02-05', to: '2030-02-01' }), { from: '2030-02-01', to: '2030-02-05' });
  assert.match(trendText(body, body, today), /trend is down about 1\.4 lb a week/);
  assert.match(trendText(body.slice(0, 2), body.slice(0, 2), '2030-01-02'), /^Not enough data yet/);
});

test('the comparison says nothing until enough is logged', () => {
  const none = compare({ days: [], exercises: {} }, '2030-01-01', '2030-01-30', '2030-01-30');
  assert.deepEqual([none.weight, none.kcal, none.protein, none.volume, none.sleepHours, none.sleepRating], [null, null, null, null, null, null]);
  const food = Array.from({ length: 8 }, (_, i) => ({ date: addDays('2030-01-01', i), kcal: 2000, protein: i < 3 ? 160 : 100 }));
  const full = compare({ days: [], food, exercises: {}, proteinTarget: 150 }, '2030-01-01', '2030-01-30', '2030-01-30');
  assert.equal(full.kcal, 2000);
  assert.deepEqual(full.protein, { hit: 3, of: 8 });
});

test('measurements: empty boxes keep, limits apply, body fat needs a source', () => {
  const old = { id: '2030-01-01', date: '2030-01-01', weight: 150, waist: 32 };
  const { row } = planMeasures(old, old.date, { chest: '40', waist: '' }, '');
  assert.deepEqual(row, { ...old, chest: 40 });
  assert.match(planMeasures(old, old.date, { arm: '99' }, '').error, /Arm must be from 6 to 30/);
  assert.match(planMeasures(old, old.date, { bodyFat: '20' }, '').error, /where/);
  assert.equal(planMeasures(old, old.date, { bodyFat: '20' }, 'tape').row.bodyFatSource, 'tape');
  assert.match(planMeasures(old, old.date, {}, '').error, /at least one/);
  assert.equal(readMeasure('2', 'bodyFat'), undefined);
  assert.deepEqual(clearMeasures({ ...row, bodyFat: 20, bodyFatSource: 'tape' }), { id: old.id, date: old.date, weight: 150, waist: null });
  assert.equal(clearMeasures({ ...row, weight: null }), null);
  const waist = measureChanges([old, { id: '2030-02-01', date: '2030-02-01', waist: 31 }]).find((m) => m.key === 'waist');
  assert.equal(waist.change, -1);
});
