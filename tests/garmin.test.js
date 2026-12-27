// Watch import: checking, merging, duplicates, partial days, bad values, cut-off imports. All data is made up.
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDays, lastSync } from '../src/garmin.js';
import { suggestion } from '../src/readiness.js';
import { healthSignal } from '../src/health.js';
import { openDb } from '../src/db.js';

const now = Date.parse('2030-02-01T12:00:00Z');
const pay = (days, syncedAt = '2030-02-01T08:00:00Z', extra = {}) => ({ app: 'fitapp-garmin', v: 1, device: 'Test watch', syncedAt, days, ...extra });
const merge = (existing, payload) => mergeDays(existing, payload, { now });
const apply = (existing, rows) => [...new Map([...existing, ...rows].map((r) => [r.id, r])).values()];

test('a day is stored with only known fields and real values', () => {
  const r = merge([], pay([{ date: '2030-01-31', steps: 4000.4, restingHr: 61, secret: 'x', weight: 1 }]));
  assert.deepEqual([r.accepted, r.skipped, r.problems], [1, 0, []]);
  assert.deepEqual(r.rows[0], { id: '2030-01-31', date: '2030-01-31', source: 'garmin', sleepHours: null, hrv: null, restingHr: 61, stress: null, steps: 4000, syncedAt: '2030-02-01T08:00:00.000Z' });
  assert.deepEqual(r.fields.sort(), ['restingHr', 'steps']);
});

test('wrong files are refused whole', () => {
  for (const bad of [null, [], {}, { app: 'other', v: 1 }, pay([], undefined), pay([{ date: '2030-01-31', steps: 1 }], 'soon'), pay([{ date: '2030-01-31', steps: 1 }], '2031-01-01T00:00:00Z'), pay([{ date: '2030-01-31', steps: 1 }], undefined, { v: 2 })]) {
    const r = merge([], bad);
    assert.deepEqual([r.accepted, r.rows.length, r.problems.length], [0, 0, 1], JSON.stringify(bad));
  }
});

test('bad values are left out and said, bad days are skipped', () => {
  const r = merge([], pay([
    { date: '2030-01-30', steps: -5, restingHr: 500, hrv: '40', stress: NaN, spo2: 97, stepsHourly: [1, 2], bodyBattery: { low: 80, high: 20 }, sleep: { deep: 2000, stages: [{ stage: 'nap', start: 1, end: 2 }] } },
    { date: '2030-13-40', steps: 100 }, { date: '2031-05-05', steps: 100 }, null, { date: '2030-01-29' }, { date: '2030-01-28', steps: null },
  ]));
  assert.deepEqual([r.accepted, r.skipped], [1, 5]);
  assert.deepEqual(Object.keys(r.rows[0]).sort(), ['date', 'hrv', 'id', 'restingHr', 'sleepHours', 'source', 'spo2', 'stress', 'syncedAt']);
  assert.equal(r.rows[0].restingHr, null);
  assert.ok(r.problems.some((p) => /restingHr/.test(p)));
});

test('partial days keep what was there; the newest sync wins', () => {
  let saved = merge([], pay([{ date: '2030-01-31', steps: 1000, restingHr: 60, sleep: { rem: 60, light: 200, deep: 40, awake: 10 } }])).rows;
  assert.equal(saved[0].sleepHours, 5);
  saved = apply(saved, merge(saved, pay([{ date: '2030-01-31', steps: 5000, restingHr: null, sleep: { rem: 70 } }], '2030-02-01T10:00:00Z')).rows);
  assert.deepEqual([saved[0].steps, saved[0].restingHr, saved[0].sleep.rem, saved[0].sleep.light], [5000, 60, 70, 200]);
  // An older export only fills gaps.
  saved = apply(saved, merge(saved, pay([{ date: '2030-01-31', steps: 10, hrv: 50 }], '2030-01-31T20:00:00Z')).rows);
  assert.deepEqual([saved.length, saved[0].steps, saved[0].hrv, saved[0].syncedAt], [1, 5000, 50, '2030-02-01T10:00:00.000Z']);
});

test('hourly steps and stages are checked and merged', () => {
  const hourly = Array.from({ length: 24 }, (_, i) => (i < 8 ? i : null));
  const stages = [{ stage: 'deep', start: '2030-01-31T02:00:00Z', end: '2030-01-31T03:00:00Z' }, { stage: 'light', start: '2030-01-31T01:00:00Z', end: '2030-01-31T02:00:00Z' }];
  const one = merge([], pay([{ date: '2030-01-31', stepsHourly: hourly, sleep: { stages } }])).rows;
  assert.deepEqual(one[0].sleep.stages.map((s) => s.stage), ['light', 'deep']);
  const two = merge(one, pay([{ date: '2030-01-31', stepsHourly: hourly.map((v, i) => (i === 9 ? 90 : null)) }], '2030-02-01T09:00:00Z')).rows;
  assert.deepEqual([two[0].stepsHourly[3], two[0].stepsHourly[9], two[0].stepsHourly[20]], [3, 90, null]);
});

test('the same day twice, or the same file twice, never makes a second row', () => {
  const file = pay([{ date: '2030-01-31', steps: 100 }, { date: '2030-01-31', restingHr: 55 }]);
  const first = merge([], file);
  assert.deepEqual([first.accepted, first.rows.length, first.rows[0].steps, first.rows[0].restingHr], [1, 1, 100, 55]);
  const again = merge(first.rows, file);
  assert.deepEqual([again.accepted, again.rows.length], [1, 0]);
});

test('an import cut off part way can simply be run again', async () => {
  const days = Array.from({ length: 10 }, (_, i) => ({ date: `2030-01-${10 + i}`, steps: 1000 + i }));
  const db = await openDb({ name: 'cut' });
  for (const row of merge([], pay(days)).rows.slice(0, 4)) await db.put('health', row);
  const rest = merge(await db.all('health'), pay(days));
  assert.equal(rest.rows.length, 6);
  for (const row of rest.rows) await db.put('health', row);
  assert.deepEqual(await db.all('health'), merge([], pay(days)).rows);
  db.close();
});

test('last sync is null until something was really imported', () => {
  assert.equal(lastSync([{ date: '2030-01-01', restingHr: 60 }], undefined), null);
  assert.equal(lastSync([{ syncedAt: '2030-01-01T00:00:00Z' }], { syncedAt: '2030-01-02T00:00:00Z' }), Date.parse('2030-01-02T00:00:00Z'));
});

test('the suggestion only adds caution and says what is missing', () => {
  const none = healthSignal([], '2030-02-01');
  const strained = { level: 'strained', flags: ['stress is higher than your normal', 'you slept less than your normal'] };
  const good = { level: 'good', flags: [] };
  assert.equal(suggestion(undefined, none).title, 'Not enough data yet');
  assert.equal(suggestion(undefined, good).level, null);
  assert.equal(suggestion({ sleep: 4, feel: 4 }, strained).level, 'lighter');
  assert.equal(suggestion({ sleep: 1, feel: 1 }, good).level, 'recover');
  assert.equal(suggestion({ sleep: 4, feel: 4, fatigue: 5 }, none).level, 'lighter');
  assert.equal(suggestion({ sleep: 4, feel: 4 }, strained).watch.length, 2);
  assert.match(suggestion({ shoulder: 2 }, none).shoulder, /professional/);
  assert.equal(suggestion({ shoulder: 1 }, none).shoulder, '');
});
