// Recovery check, lighter day, home or gym, cardio log, treadmill finisher and a next week
// that adapts. All data is made up and lives in a throwaway browser profile.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { start, seed } from './harness.js';

const { url, context, close } = await start();
const shots = process.env.SHOTS;
const errors = [];
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.clock.install({ time: new Date('2030-01-07T14:00:00') });
await page.goto(url);
const shot = (name, el) => shots && (el ?? page).screenshot({ path: join(shots, `${name}.png`) });
const rows = (store) => page.evaluate((s) => new Promise((res) => {
  const open = indexedDB.open('fitness');
  open.onsuccess = () => {
    const req = open.result.transaction(s).objectStore(s).getAll();
    req.onsuccess = () => { open.result.close(); res(req.result); };
  };
}), store);
const until = async (store, test) => {
  for (let i = 0; i < 50; i++) {
    const r = await rows(store);
    if (test(r)) return r;
    await page.waitForTimeout(100);
  }
  assert.fail(`timed out on ${store}`);
};
const tab = (name) => page.locator('#nav').getByRole('button', { name, exact: true }).click();

await page.getByRole('button', { name: 'Create my plan' }).click();
await page.getByRole('button', { name: 'Start workout' }).waitFor();

// Recovery check: merged into the daily row that other parts of the app also write.
await seed(page, { daily: [{ id: '2030-01-07', date: '2030-01-07', creatine: true, shake: false, sleep: null, feel: null }] });
await page.reload();
const recovery = page.locator('#training-recovery');
await page.locator('#training-recovery summary').click();
await recovery.getByRole('group', { name: /sleep/ }).getByRole('button', { name: '2' }).click();
await recovery.getByRole('group', { name: /feel/ }).getByRole('button', { name: '3' }).click();
await recovery.getByRole('group', { name: 'Are you sore?' }).getByRole('button', { name: 'Yes' }).click();
await recovery.getByText('Go lighter.').waitFor();
await recovery.getByRole('button', { name: 'Go lighter' }).click();
await recovery.getByText('1 set less per main lift').waitFor();
await page.getByText('Lighter version, as you chose today.').waitFor();
const [day] = await until('daily', (r) => r[0]?.mode === 'lighter');
assert.deepEqual([day.creatine, day.sleep, day.feel, day.sore], [true, 2, 3, true]);
await shot('recovery', recovery);

// Home or gym on Today changes the listed exercises, not the stored plan.
const plan = JSON.stringify((await rows('plans'))[0]);
await page.getByRole('button', { name: 'Gym', exact: true }).click();
await page.locator('summary', { hasText: 'Leg press' }).waitFor();
await shot('today-gym');
assert.equal(JSON.stringify((await rows('plans'))[0]), plan);
await page.getByRole('button', { name: 'Home', exact: true }).click();
await page.locator('summary', { hasText: 'Dumbbell squat to bench' }).waitFor();

// Cardio: add, edit, delete.
const cardio = page.locator('#training-cardio');
await cardio.getByText('Add cardio').click();
await cardio.getByRole('button', { name: 'Save cardio' }).click();
await cardio.getByText('Enter minutes from 1 to 600.').waitFor();
await cardio.getByLabel('Minutes').fill('22');
await cardio.getByLabel('Effort').selectOption('moderate');
await cardio.getByLabel('Miles (optional)').fill('1.2');
await cardio.getByLabel('Average heart rate (optional)').fill('118');
await shot('cardio-form', cardio);
await cardio.getByRole('button', { name: 'Save cardio' }).click();
await cardio.getByText('22 min, moderate, 1.2 mi, heart rate 118').waitFor();
await cardio.getByRole('button', { name: 'Edit', exact: true }).click();
await cardio.getByLabel('Minutes').fill('25');
await cardio.getByLabel('Type').selectOption('run');
await cardio.getByRole('button', { name: 'Save change' }).click();
await cardio.getByText('25 min, moderate').waitFor();
assert.equal((await rows('cardio')).length, 1);
await shot('cardio', cardio);
await cardio.getByRole('button', { name: 'Delete' }).click();
await cardio.getByRole('button', { name: 'Tap again to delete' }).click();
await until('cardio', (r) => !r.length);

// Start the lighter workout.
await page.getByRole('button', { name: 'Start workout' }).click();
await page.getByText('Lighter workout').waitFor();
assert.equal(await page.locator('#ex-squat-bench .set').count(), 1);
let [session] = await rows('sessions');
assert.equal(session.lighter, true);

// Gym inside the workout, then swap one move.
await page.getByRole('button', { name: 'Gym', exact: true }).click();
await page.locator('#ex-leg-press').waitFor();
const pull = page.locator('.c[id="ex-lat-pulldown"]');
await pull.getByText('Swap exercise').click();
await pull.getByRole('button', { name: 'Seated cable row' }).click();
await page.locator('#ex-cable-row').waitFor();
await page.locator('#ex-cable-row').getByText('How to do it').click();
assert.ok(await page.locator('#ex-cable-row img').first().evaluate((i) => i.decode().then(() => i.naturalWidth > 0)));
await shot('workout-gym', page.locator('#ex-cable-row'));
await shot('workout-top');

// A saved set keeps its exercise through a switch and hides the swap control.
const press = page.locator('#ex-leg-press .set').first();
await press.getByLabel('lb', { exact: true }).fill('120');
await press.getByRole('button', { name: '3', exact: true }).click();
await press.getByRole('button', { name: 'Save set' }).click();
await page.locator('#ex-leg-press .set.done').waitFor();
assert.equal(await page.locator('#ex-leg-press').getByText('Swap exercise').count(), 0);
await page.getByRole('button', { name: 'Home', exact: true }).click();
await page.locator('#ex-one-arm-row').waitFor();
assert.equal(await page.locator('#ex-leg-press').count(), 1);

// Treadmill finisher: counted once, removed when unticked.
const finisher = page.getByRole('checkbox', { name: /treadmill walk.*8 min/i });
await finisher.check();
await until('cardio', (r) => r.length === 1 && r[0].minutes === 8 && r[0].effort === 'easy' && r[0].sessionId);
await finisher.uncheck();
await until('cardio', (r) => !r.length);
await finisher.check();
await until('cardio', (r) => r.length === 1);
// Cancelling the workout removes it again.
await page.getByRole('button', { name: 'Cancel workout' }).click();
await page.getByRole('button', { name: 'Tap again' }).click();
await until('cardio', (r) => !r.length);
await page.getByRole('button', { name: 'Start workout' }).click();
await finisher.check();
await page.locator('#ex-squat-bench .set').getByLabel('lb', { exact: true }).fill('20');
await page.locator('#ex-squat-bench .set').getByRole('button', { name: '3', exact: true }).click();
await page.locator('#ex-squat-bench .set').getByRole('button', { name: 'Save set' }).click();
await page.locator('.set.done').waitFor();
await page.getByRole('button', { name: 'Finish workout' }).click();
await page.getByText('Workout saved.').waitFor();
assert.equal((await rows('cardio')).length, 1);

// Two weeks later: seeded history with fast weight loss and lifts going down.
const done = (id, date, planId, dayIndex) => ({ id, date, planId, dayIndex, status: 'done', startedAt: Date.parse(`${date}T14:00:00`), title: 'Full body A', day: { exercises: [] }, checks: {} });
const lift = (sessionId, weight) => ['flat-press', 'one-arm-row'].map((exId) => ({ id: `${sessionId}|${exId}|1`, sessionId, exId, n: 1, weight, reps: 10, rir: 2, at: 1 }));
await seed(page, {
  plans: [{ id: 'week-1', weekIndex: 1, startDate: '2030-01-14', mainSets: 2, walkMinutes: 9, days: [{ date: '2030-01-14' }, { date: '2030-01-16' }, { date: '2030-01-18' }, { date: '2030-01-20' }] }],
  sessions: [0, 1, 2, 3].map((i) => done(`h${i}`, `2030-01-${14 + i * 2}`, 'week-1', i)),
  sets: [...lift('h0', 40), ...lift('h1', 40), ...lift('h3', 30)],
  body: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ id: `2030-01-${String(7 + i * 2).padStart(2, '0')}`, date: `2030-01-${String(7 + i * 2).padStart(2, '0')}`, weight: 200 - i, waist: null })),
});
await page.clock.setSystemTime(new Date('2030-01-21T14:00:00'));
await page.reload();
await tab('Week');
await page.getByRole('heading', { name: 'Week 3' }).waitFor();
await page.getByRole('heading', { name: 'Why this week looks like this' }).waitFor();
await page.getByText('lifts are going down').waitFor();
const week = (await rows('plans')).find((p) => p.id === 'week-2');
assert.deepEqual([week.adapt.setsDelta, week.adapt.walkDelta, week.mainSets, week.walkMinutes], [-1, 0, 2, 9]);
await page.locator('#training-cardio').waitFor();
await shot('week');

// A week saved before this feature has no reasons and still opens.
await page.evaluate(() => new Promise((res) => {
  const open = indexedDB.open('fitness');
  open.onsuccess = () => {
    const store = open.result.transaction('plans', 'readwrite').objectStore('plans');
    store.get('week-2').onsuccess = (e) => {
      const { adapt, baseSets, ...old } = e.target.result;
      store.put(old).onsuccess = () => { open.result.close(); res(); };
    };
  };
}));
await page.reload();
await tab('Week');
await page.getByRole('heading', { name: 'Week 3' }).waitFor();
assert.equal(await page.getByRole('heading', { name: 'Why this week looks like this' }).count(), 0);
await tab('Today');
await page.getByRole('button', { name: 'Start workout' }).waitFor();
await shot('today');
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

assert.deepEqual(errors, []);
await close();
console.log('Training checks passed. Test data removed.');
