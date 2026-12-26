import { test } from 'node:test';
import assert from 'node:assert/strict';
import { healthSignal, heartRange } from '../src/health.js';
import { adaptPlan } from '../src/adapt.js';
import { generateWeek, addDays, DEFAULT_PROFILE, DAY_OFFSETS } from '../src/generator.js';

const today = '2030-03-10';
// 35 made-up days; the last 7 can differ from the 28 before.
const rows = (last = {}, normal = {}) => Array.from({ length: 35 }, (_, i) => ({
  date: addDays(today, i - 34), sleepHours: 7.5, hrv: 50 + (i % 3), restingHr: 60 + (i % 2), stress: 30, ...normal, ...(i >= 28 ? last : {}),
}));

test('health compares with your own normal and needs enough days', () => {
  assert.equal(healthSignal([], today).level, null);
  assert.equal(healthSignal(rows().slice(-15), today).level, null);
  assert.equal(healthSignal(rows({ hrv: 38, restingHr: 68 }), today).level, 'strained');
  assert.equal(healthSignal(rows({ hrv: 38 }), today).level, 'watch');
  assert.equal(healthSignal(rows({ hrv: 55, restingHr: 58, sleepHours: 8 }), today).level, 'good');
  // Low but normal for this person is not a warning.
  assert.equal(healthSignal(rows({ hrv: 21 }, { hrv: 21, restingHr: 75 }), today).flags.length, 0);
  assert.equal(healthSignal(rows({ hrv: null, restingHr: null, sleepHours: null, stress: null }), today).level, null);
});

test('heart rate range is moderate at most, and unknown without age or resting rate', () => {
  const [lo, hi] = heartRange('steady', 1990, 60, today);
  assert.ok(lo > heartRange('easy', 1990, 60, today)[0] && hi <= 60 + (208 - 28 - 60) * 0.6);
  assert.equal(heartRange('easy', undefined, 60, today), null);
  assert.equal(heartRange('easy', 1990, undefined, today), null);
});

const profile = { ...DEFAULT_PROFILE, startDate: '2030-02-10' };
const last = { ...generateWeek({ profile, weekIndex: 3 }), baseSets: 3, mainSets: 3, walkMinutes: 12 };
const full = last.days.map((d, dayIndex) => ({ id: `s${dayIndex}`, planId: last.id, dayIndex, status: 'done', date: d.date, startedAt: dayIndex }));
const run = (o = {}) => adaptPlan({ profile, today, weekIndex: 4, previousPlan: last, sessions: full, nutrition: { birthYear: 1990 }, ...o });

test('good numbers make the walk brisker but not longer; strain takes work away', () => {
  const good = rows({ hrv: 55, restingHr: 58, sleepHours: 8 });
  const a = run({ health: good });
  assert.deepEqual([a.pace, a.walkDelta, a.restWalks], ['steady', 0, 2]);
  assert.equal(run({ health: good, weekIndex: 3, previousPlan: { ...last, weekIndex: 2 } }).pace, 'easy');
  assert.equal(run({ health: good, sessions: [] }).pace, 'easy');
  assert.equal(run({ health: good, nutrition: null }).pace, 'easy');
  assert.equal(run({ health: good, daily: [{ date: today, sore: true }] }).pace, 'easy');
  const s = run({ health: rows({ hrv: 38, restingHr: 68 }) });
  assert.deepEqual([s.pace, s.restWalks, s.walkDelta], ['easy', 0, 0]);
  assert.ok(s.setsDelta <= 0 && s.reasons.some((r) => r.includes('watch shows some strain')));
  assert.equal(run({ health: rows({ hrv: 38, restingHr: 68 }), daily: [{ date: today, sleep: 2 }] }).deload, true);
  const fast = [1, 2, 3].map((n) => ({ date: addDays(today, -n), kind: 'walk', effort: 'easy', minutes: 10, avgHr: 165 }));
  assert.equal(run({ health: good, cardio: fast }).pace, 'easy');
  assert.equal(run().pace, 'easy'); // no watch: same as before
});

test('two rest-day walks from week 2, on rest days, dropped when recovery is poor', () => {
  const plan = (weekIndex, adapt, p = profile) => generateWeek({ profile: p, weekIndex, adapt });
  const adapt = (weekIndex, daily = []) => adaptPlan({ profile, today, weekIndex, daily });
  assert.deepEqual(plan(0, adapt(0)).walks, []);
  for (const daysPerWeek of Object.keys(DAY_OFFSETS).map(Number)) {
    const w = plan(1, adapt(1), { ...profile, daysPerWeek });
    assert.equal(w.walks.length, 2);
    assert.ok(w.walks.every((x) => x.minutes === 20 && !w.days.some((d) => d.date === x.date)));
  }
  assert.deepEqual(plan(1, adapt(1, [{ date: today, sore: true }])).walks, []);
  assert.deepEqual(plan(1, adapt(1), { ...profile, restWalks: false }).walks, []);
});
