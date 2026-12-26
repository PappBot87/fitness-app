import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { openDb, MIGRATIONS } from '../src/db.js';
import { exportData, importData } from '../src/backup.js';
import { nextWeight, currentWeight, xpTotal, levelFor } from '../src/progression.js';
import { generateWeek, DEFAULT_PROFILE, weekIndexFor, todayIso, allowed } from '../src/generator.js';
import { EXERCISES, byId } from '../src/exercises.js';
import { figure } from '../src/figures.js';
import { secondsLeft } from '../src/timer.js';
import { weightTrend, intakeAverage, cardioMinutes } from '../src/trends.js';
import { worker, files } from '../scripts/build-sw.js';

let n = 0;
const fresh = () => `t${n++}`;
const set = (id, extra = {}) => ({ id, sessionId: 's1', exId: 'flat-press', n: 1, weight: 20, reps: 10, rir: 3, at: 1, ...extra });

test('saves and edits a set, and keeps it after reopening', async () => {
  const name = fresh();
  let db = await openDb({ name });
  await db.put('sets', set('a'));
  await db.put('sets', set('a', { weight: 25 }));
  db.close();
  db = await openDb({ name });
  assert.deepEqual((await db.all('sets')).map((s) => s.weight), [25]);
  db.close();
});

test('a schema upgrade keeps existing data', async () => {
  const name = fresh();
  let db = await openDb({ name });
  await db.put('sets', set('a'));
  await db.put('kv', { key: 'profile', value: { daysPerWeek: 4 } });
  db.close();
  db = await openDb({ name, migrations: [...MIGRATIONS, (idb) => idb.createObjectStore('added', { keyPath: 'id' })] });
  assert.equal(db.version, MIGRATIONS.length + 1);
  assert.equal((await db.get('sets', 'a')).weight, 20);
  assert.equal((await db.get('kv', 'profile')).value.daysPerWeek, 4);
  db.close();
});

test('a phone on the first released database upgrades to the current one', async () => {
  const name = fresh();
  let db = await openDb({ name, migrations: MIGRATIONS.slice(0, 1) });
  await db.put('sets', set('a'));
  const old = await exportData({ version: 1, all: async (s) => (['kv', 'plans', 'sessions', 'sets'].includes(s) ? db.all(s) : undefined) }, '1.0.0');
  db.close();
  db = await openDb({ name });
  assert.equal((await db.get('sets', 'a')).weight, 20);
  assert.deepEqual(await db.all('body'), []);
  await importData(db, JSON.parse(JSON.stringify(old)));
  assert.equal((await db.all('sets')).length, 1);
  db.close();
});

test('backup restores everything, and a damaged file changes nothing', async () => {
  const from = await openDb({ name: fresh() });
  await from.put('sets', set('a'));
  await from.put('kv', { key: 'weight:flat-press', value: { weight: 30, at: 5 } });
  const backup = JSON.parse(JSON.stringify(await exportData(from, '1.0.0')));

  const to = await openDb({ name: fresh() });
  await to.put('sets', set('old'));
  await assert.rejects(importData(to, { app: 'other' }), /not a backup/);
  await assert.rejects(importData(to, { ...backup, stores: { ...backup.stores, sets: [{}] } }), /damaged/);
  await assert.rejects(importData(to, { ...backup, schema: 99 }), /newer/);
  assert.deepEqual((await to.all('sets')).map((s) => s.id), ['old']);
  await importData(to, backup);
  assert.deepEqual(await to.all('sets'), await from.all('sets'));
  assert.deepEqual(await to.all('kv'), await from.all('kv'));
  from.close(); to.close();
});

test('progression maths', () => {
  const r = { repMin: 8, repMax: 12, step: 5, max: 90 };
  const next = (...s) => nextWeight(s.map(([weight, reps, rir]) => ({ weight, reps, rir })), r).weight;
  assert.equal(next([20, 10, 4], [20, 10, 4]), 25); // easy
  assert.equal(next([20, 12, 2], [20, 12, 3]), 25); // top of the range
  assert.equal(next([20, 10, 3], [20, 10, 2]), 20); // hold
  assert.equal(next([20, 6, 1]), 15); // too hard
  assert.equal(next([20, 10, 0]), 15);
  assert.equal(next([90, 12, 4]), 90); // heaviest dumbbell
  assert.equal(next([0, 6, 0]), 0);
  assert.equal(nextWeight([], r), null);
});

test('a manual weight correction wins until the next time you train it', () => {
  const sessions = [{ id: 's1', startedAt: 100 }];
  const r = { repMin: 8, repMax: 12 };
  assert.equal(currentWeight('flat-press', sessions, [set('a')], { weight: 40, at: 200 }, r).weight, 40);
  assert.equal(currentWeight('flat-press', sessions, [set('a')], { weight: 40, at: 50 }, r).weight, 20);
});

test('XP counts finished workouts only', () => {
  const sessions = [{ id: 's1', status: 'done' }, { id: 's2', status: 'active' }];
  const sets = [set('a'), set('b'), set('c', { sessionId: 's2' })];
  assert.equal(xpTotal(sessions, sets), 110);
  assert.deepEqual(levelFor(610), { level: 2, into: 110, size: 500 });
});

const profile = { ...DEFAULT_PROFILE, startDate: '2030-01-06' };

test('week one is gentle, short and repeatable', () => {
  const plan = generateWeek({ profile, weekIndex: 0 });
  assert.deepEqual(plan.days.map((d) => d.date), ['2030-01-06', '2030-01-08', '2030-01-10', '2030-01-12']);
  for (const d of plan.days) {
    assert.ok(d.exercises.length >= 5 && d.exercises.length <= 6);
    assert.ok(d.exercises.every((e) => e.sets === 2 && e.rir === '3 to 4'));
    assert.ok(d.warmup.length && d.finisher.length && d.cooldown.length);
  }
  assert.deepEqual(plan, generateWeek({ profile, weekIndex: 0 }));
});

test('later weeks add work only when you have been consistent, and each month varies', () => {
  const two = generateWeek({ profile, weekIndex: 1 });
  const finished = two.days.map((d, dayIndex) => ({ planId: two.id, dayIndex, status: 'done' }));
  const good = generateWeek({ profile, weekIndex: 2, previousPlan: two, sessions: finished });
  const missed = generateWeek({ profile, weekIndex: 2, previousPlan: two, sessions: [] });
  assert.equal(good.days[0].exercises[0].sets, 3);
  assert.equal(missed.days[0].exercises[0].sets, 2);
  assert.ok(good.walkMinutes > missed.walkMinutes);
  const ids = (w) => generateWeek({ profile, weekIndex: w }).days[0].exercises.map((e) => e.exId).join();
  assert.equal(ids(0), ids(3));
  assert.notEqual(ids(0), ids(4));
});

test('areas to protect and missing equipment are respected', () => {
  for (const protect of [['shoulder'], ['knee'], ['lower back'], ['shoulder', 'knee', 'lower back']]) {
    for (let w = 0; w < 16; w++) {
      const p = { ...profile, protect };
      for (const d of generateWeek({ profile: p, weekIndex: w }).days) {
        assert.ok(d.exercises.length >= 4);
        assert.ok(d.exercises.every((e) => allowed(e.exId, p)));
      }
    }
  }
  const bare = generateWeek({ profile: { ...profile, equipment: ['dumbbells'] }, weekIndex: 0 });
  assert.ok(bare.days.every((d) => d.exercises.every((e) => !byId[e.exId].needs.length)));
  assert.equal(bare.days[0].finisher[0].exId, 'march');
});

test('dates and rest timer', () => {
  assert.equal(weekIndexFor('2030-03-03', '2030-03-09'), 0);
  assert.equal(weekIndexFor('2030-03-03', '2030-03-10'), 1); // across a clock change
  assert.equal(weekIndexFor('2030-03-03', '2030-03-01'), 0);
  assert.match(todayIso(), /^\d{4}-\d\d-\d\d$/);
  assert.equal(secondsLeft(100000, 10000), 90);
  assert.equal(secondsLeft(100000, 500000), 0);
});

test('every exercise has a demo and written cues', () => {
  for (const e of EXERCISES) {
    assert.ok(e.cues.length >= 2, e.id);
    if (e.img) for (const p of ['relaxation', 'tension']) assert.ok(existsSync(`assets/ex/${e.img}-${p}.svg`), e.id);
    else assert.ok(figure(e.art, 0) && figure(e.art, 1), e.id);
  }
});

test('sw.js is up to date and lists every app file', () => {
  assert.equal(readFileSync('sw.js', 'utf8'), worker, 'run: node scripts/build-sw.js');
  assert.ok(files.includes('src/app.js') && files.includes('assets/fonts/figtree.woff2'));
});

test('trends need enough data and ignore today for intake', () => {
  const body = [0, 4, 8, 12].map((d) => ({ date: `2030-01-${String(d + 1).padStart(2, '0')}`, weight: 100 - d / 7 }));
  const t = weightTrend(body, '2030-01-13');
  assert.ok(Math.abs(t.perWeek + 1) < 1e-9);
  assert.equal(weightTrend(body.slice(0, 3), '2030-01-13').perWeek, null);
  assert.equal(weightTrend([], '2030-01-13').latest, null);
  const food = [{ date: '2030-01-12', kcal: 1000, protein: 50 }, { date: '2030-01-12', kcal: 500, protein: 20 }, { date: '2030-01-13', kcal: 100, protein: 1 }];
  assert.deepEqual(intakeAverage(food, '2030-01-13'), { days: 1, kcal: 1500, protein: 70 });
  assert.equal(cardioMinutes([{ date: '2030-01-06', minutes: 9 }, { date: '2030-01-07', minutes: 8 }], '2030-01-13'), 8);
});
