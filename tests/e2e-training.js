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
await recovery.getByRole('button', { name: /Recovery check/ }).click();
const checkin = page.locator('#health-checkin');
await checkin.getByRole('button', { name: 'Okay' }).click();
await checkin.getByText('More about today').click();
await checkin.getByRole('group', { name: 'Sleep quality' }).getByRole('button', { name: '2' }).click();
await checkin.getByRole('group', { name: 'Muscle soreness' }).getByRole('button', { name: '4' }).click();
const advice = page.locator('#health-advice');
await advice.getByRole('heading', { name: 'Recover today' }).waitFor();
await advice.getByRole('button', { name: 'Go lighter' }).click();
await advice.getByText('1 set less per main lift').waitFor();
const [day] = await until('daily', (r) => r[0]?.mode === 'lighter');
assert.deepEqual([day.creatine, day.sleep, day.feel, day.sore, day.soreness], [true, 2, 3, true, 4]);
await shot('recovery', advice);
await tab('Today');
await recovery.getByText('You chose to go lighter today').waitFor();
await page.getByText('• Lighter').waitFor();

// Home or gym on Train changes the listed exercises, not the stored plan. Today has no card for it.
assert.equal(await page.getByRole('button', { name: 'Gym', exact: true }).count(), 0);
assert.equal(await page.locator('#training-cardio').count(), 0);
const plan = JSON.stringify((await rows('plans'))[0]);
await tab('Train');
await page.getByRole('button', { name: 'Gym', exact: true }).click();
await page.locator('.item', { hasText: 'Leg press' }).first().waitFor({ state: 'attached' });
await shot('train-gym');
assert.equal(JSON.stringify((await rows('plans'))[0]), plan);
await page.getByRole('button', { name: 'Home', exact: true }).click();
await page.locator('.item', { hasText: 'Dumbbell squat to bench' }).first().waitFor({ state: 'attached' });

// Cardio: add, edit, delete.
const cardio = page.locator('#training-cardio');
await cardio.getByText('Add cardio').click();
await cardio.getByRole('button', { name: 'Save cardio' }).click();
await cardio.getByText('Enter minutes from 1 to 600.').waitFor();
await cardio.getByLabel('Minutes').fill('22');
await cardio.locator('#training-effort').selectOption('moderate');
await cardio.getByLabel('Distance (km)').fill('1.2');
await cardio.getByLabel('Speed (km/h)').fill('5.5');
await cardio.getByLabel('Incline (%)').fill('4');
await cardio.getByLabel('RPE, 1 to 10').fill('5');
await cardio.getByLabel('Average heart rate').fill('118');
await cardio.getByLabel('Max heart rate').fill('100');
await cardio.getByRole('button', { name: 'Save cardio' }).click();
await cardio.getByText('Max heart rate is below the average.').waitFor();
await cardio.getByLabel('Max heart rate').fill('140');
await shot('cardio-form', cardio);
await cardio.getByRole('button', { name: 'Save cardio' }).click();
await cardio.getByText('22 min, moderate, 1.2 km, 5.5 km/h, 4% incline, RPE 5, heart rate 118, max 140').waitFor();
const [first] = await rows('cardio');
assert.equal(first.distance, 0.7456);
// Miles: the same session, converted. Saving without typing keeps the stored numbers.
await cardio.getByRole('button', { name: 'Edit', exact: true }).click();
await cardio.locator('#training-unit').selectOption('mph');
await until('kv', (r) => r.find((x) => x.key === 'profile').value.speedUnit === 'mph');
assert.equal(await cardio.getByLabel('Distance (mi)').inputValue(), '0.75');
await cardio.locator('#training-unit').selectOption('kmh');
await cardio.getByLabel('Minutes').fill('25');
await cardio.locator('#training-kind').selectOption('run');
await cardio.getByRole('button', { name: 'Save change' }).click();
await cardio.getByText('25 min, moderate').waitFor();
const edited = await rows('cardio');
assert.deepEqual([edited.length, edited[0].distance, edited[0].speed], [1, first.distance, first.speed]);
await shot('cardio', cardio);
// A similar later session is compared with it.
await seed(page, { cardio: [{ ...edited[0], id: 'cardio-old', date: '2030-01-01', at: 1, minutes: 20, avgHr: 126 }] });
await page.reload();
await tab('Train');
await cardio.getByText('5 min longer, heart rate 8 lower.').waitFor();
await cardio.getByText('Similar sessions (1)').click();
for (let i = 0; i < 2; i++) {
  await cardio.getByRole('button', { name: 'Delete' }).first().click();
  await cardio.getByRole('button', { name: 'Tap again to delete' }).click();
  await until('cardio', (r) => r.length === 1 - i);
}
await tab('Today');

// Start the lighter workout. One step at a time: warm-up, each lift, cardio, cooldown.
await page.getByRole('button', { name: 'Start workout' }).click();
await page.getByText('Lighter workout').waitFor();
const step = (id) => page.locator(`#workout-step[data-step="${id}"]`);
const goTo = (name) => page.locator('.steps-bar').getByRole('button', { name, exact: true }).click();
const menu = () => page.getByRole('button', { name: 'Workout options' }).click();
const sheet = page.locator('#sheet');
const logSet = async (weight) => {
  await page.getByRole('button', { name: 'Log set', exact: true }).click();
  if (await sheet.evaluate((el) => el.open)) {
    await sheet.locator('[data-sheet="weight"]').fill(weight);
    await sheet.getByRole('button', { name: 'Log set' }).click();
  }
  await page.locator('.set-row.saved').first().waitFor();
};
await goTo('Dumbbell squat to bench');
await step('squat-bench').waitFor();
assert.equal(await page.locator('.set-row').count(), 1);
let [session] = await rows('sessions');
assert.equal(session.lighter, true);

// Gym inside the workout, from the menu, then swap one move.
await menu();
await sheet.getByRole('button', { name: 'Gym', exact: true }).click();
await step('leg-press').waitFor();
await page.keyboard.press('Escape');
await goTo('Lat pulldown');
await menu();
await sheet.getByText('Swap exercise').click();
await sheet.getByRole('button', { name: 'Seated cable row' }).click();
await step('cable-row').waitFor();
assert.ok(await step('cable-row').locator('.media img').first().evaluate((i) => i.decode().then(() => i.naturalWidth > 0)));
await shot('workout-gym');

// A saved set keeps its exercise through a switch and cannot be swapped.
await goTo('Leg press');
await logSet('120');
await menu();
await sheet.getByText('You can swap a move until its first set is saved.').waitFor();
assert.equal(await sheet.getByText('Swap exercise').count(), 0);
await sheet.getByRole('button', { name: 'Home', exact: true }).click();
await page.keyboard.press('Escape');
await step('leg-press').waitFor();
await page.locator('.steps-bar').getByRole('button', { name: 'One-arm dumbbell row', exact: true }).waitFor();

// Treadmill finisher: counted once, removed when unticked.
const finisher = page.getByRole('checkbox', { name: /treadmill walk.*8 min/i });
await goTo('Cardio');
await finisher.check();
await until('cardio', (r) => r.length === 1 && r[0].minutes === 8 && r[0].effort === 'easy' && r[0].sessionId);
await finisher.uncheck();
await until('cardio', (r) => !r.length);
await finisher.check();
await until('cardio', (r) => r.length === 1);
// Cancelling the workout removes it again.
await menu();
await sheet.getByRole('button', { name: 'Cancel workout' }).click();
await sheet.getByRole('button', { name: /Tap again/ }).click();
await until('cardio', (r) => !r.length);
await page.getByRole('button', { name: 'Start workout' }).click();
await goTo('Cardio');
await finisher.check();
await until('cardio', (r) => r.length === 1);
await goTo('Dumbbell squat to bench');
await logSet('20');
await menu();
await sheet.getByRole('button', { name: 'Finish workout now' }).click();
await sheet.getByText('Workout saved.').waitFor();
await sheet.getByRole('button', { name: 'Done' }).click();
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
await tab('Train');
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
await tab('Train');
await page.getByRole('heading', { name: 'Week 3' }).waitFor();
assert.equal(await page.getByRole('heading', { name: 'Why this week looks like this' }).count(), 0);
await tab('Today');
await page.getByRole('button', { name: 'Start workout' }).waitFor();
await shot('today');
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

assert.deepEqual(errors, []);
await close();
console.log('Training checks passed. Test data removed.');
