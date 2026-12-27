// 1) A phone running the first release updates to this version without losing data.
// 2) A pretend week: train, weigh in, eat, walk, check in, and get an adapted next week.
import assert from 'node:assert/strict';
import { cpSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { start, seed, rows, doWorkout } from './harness.js';
import { APP_VERSION } from '../src/version.js';

const errors = [];
const watch = (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); };
let page;
// The first release and the one on the phone before version 3.
for (const [version, commit] of [['1.0.0', '8a75cf8'], ['1.1.1', 'f7d8b0c']]) {
  const app = await start();
  const { context, url, site, work } = app;
  const swap = (from) => { for (const f of ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'src', 'assets']) { rmSync(join(site, f), { recursive: true, force: true }); cpSync(join(from, f), join(site, f), { recursive: true }); } };
  const old = join(work, 'old');
  execSync(`mkdir -p ${old} && git archive ${commit} | tar x -C ${old}`);
  swap(old);
  page = await context.newPage();
  watch(page);
  await page.goto(url);
  await page.getByRole('button', { name: 'Create my plan' }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByText(`Version ${version}`).waitFor();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await page.getByRole('button', { name: 'Start workout' }).click();
  const set = page.locator('.set').first();
  await set.getByLabel('lb', { exact: true }).fill('35');
  await set.getByRole('button', { name: '3', exact: true }).click();
  await set.getByRole('button', { name: 'Save set' }).click();
  await page.locator('.set.done').waitFor();
  const extra = version === '1.0.0' ? {} : {
    body: [{ id: '2030-01-01', date: '2030-01-01', weight: 180.5, waist: 36 }, { id: '2030-01-03', date: '2030-01-03', weight: null, waist: 35.5 }],
    food: [{ id: 'f1', date: '2030-01-01', at: 1, name: 'Test bowl', kcal: 600, protein: 40, photo: null }],
    cardio: [{ id: 'c1', date: '2030-01-01', at: 1, kind: 'walk', minutes: 20, effort: 'easy', distance: 1, avgHr: null, sessionId: null }],
    daily: [{ id: '2030-01-01', date: '2030-01-01', creatine: true, shake: false, sleep: 3, feel: 4, sore: false }],
    kv: [{ key: 'goals', value: { targetWeight: 170, targetDate: '2030-06-01', targetWaist: null, reason: 'Test', setAt: '2030-01-01' } }],
  };
  await seed(page, extra.body ? extra : { kv: [] });
  const before = {};
  for (const s of ['kv', 'plans', 'sessions', 'sets', ...(extra.body ? ['body', 'food', 'cardio', 'daily'] : [])]) before[s] = await rows(page, s);

  // The update arrives mid-workout: nothing reloads and nothing is offered until the workout ends.
  swap('.');
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting, null, { timeout: 20000 });
  assert.equal(await page.getByText('An update is ready').count(), 0);
  assert.equal(await page.locator('.set.done').count(), 1);
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await page.getByRole('button', { name: 'Update now' }).click();
  await page.locator('#nav').getByRole('button', { name: 'Health', exact: true }).waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByText(`Version ${APP_VERSION}`).waitFor();
  // Every row that was there is still there, field for field.
  for (const [s, list] of Object.entries(before)) {
    const now = await rows(page, s);
    for (const row of list) {
      const kept = now.find((x) => (x.id ?? x.key) === (row.id ?? row.key));
      if (s === 'sessions') { assert.deepEqual({ ...kept, status: 0, finishedAt: 0, restEndsAt: 0, pausedMs: 0, pausedAt: 0 }, { ...row, status: 0, finishedAt: 0, restEndsAt: 0, pausedMs: 0, pausedAt: 0 }); continue; }
      assert.deepEqual(kept, row, `${version} ${s}`);
    }
  }
  if (extra.body) assert.deepEqual((await rows(page, 'weighins')).map((w) => [w.date, w.lb]), [['2030-01-01', 180.5]]);
  // Each main screen opens with the old data.
  for (const [name, heading] of [['Train', 'Train'], ['Food', 'Nutrition'], ['Progress', 'Progress'], ['Health', 'Recovery'], ['Today', 'Today']]) {
    await page.locator('#nav').getByRole('button', { name, exact: true }).click();
    await page.getByRole('heading', { name: heading, exact: true }).first().waitFor();
  }
  console.log(version, 'updated');
  await page.close();
  await app.close();
}

// ---------- pretend week ----------
const week = await start();
page = await week.context.newPage();
watch(page);
await page.clock.install({ time: new Date('2030-01-06T14:00:00') });
await page.goto(week.url);
await page.getByRole('button', { name: 'Create my plan' }).click();
const tab = (name) => page.locator('#nav').getByRole('button', { name, exact: true }).click();
for (const day of ['2030-01-06', '2030-01-08', '2030-01-10', '2030-01-12']) {
  await page.clock.setFixedTime(new Date(`${day}T14:00:00`));
  await page.reload();
  await page.getByRole('button', { name: 'Start workout' }).click();
  assert.equal(await doWorkout(page, { rir: '4+', ticks: false }), 12);
  console.log(day);
  await page.getByText('You earned 160 XP').waitFor();
  await page.locator('dialog').getByRole('button', { name: 'Done' }).click();
}
await tab('Train');
assert.equal(await page.locator('.badge', { hasText: 'Done' }).count(), 4);
await page.clock.setFixedTime(new Date('2030-01-13T14:00:00'));
await page.reload();
await tab('Train');
await page.getByRole('heading', { name: 'Week 2' }).waitFor();
await page.getByText('Why this week looks like this').waitFor();
// The longer walk is only a suggestion until it is accepted, and can be undone.
const minutes = async () => (await rows(page, 'plans')).find((p) => p.id === 'week-1').walkMinutes;
assert.equal(await minutes(), 8);
await page.getByRole('button', { name: /Plan changes and history/ }).click();
await page.getByRole('heading', { name: 'Treadmill walk goes from 8 to 9 minutes' }).waitFor();
await page.getByText('Evidence and what to expect').click();
await page.getByText('4 of 4 planned workouts done last week').waitFor();
await page.getByRole('button', { name: 'Accept', exact: true }).click();
await page.getByRole('button', { name: 'Undo this change' }).waitFor();
assert.equal(await minutes(), 9);
await page.getByRole('button', { name: 'Undo this change' }).click();
await page.getByRole('button', { name: 'Use it after all' }).click();
await page.getByRole('button', { name: 'Undo this change' }).waitFor();
assert.equal(await minutes(), 9);
assert.equal((await rows(page, 'plans')).find((p) => p.id === 'week-1').versions.length, 3);
await tab('Train');
await page.getByRole('heading', { name: 'Rest-day walks' }).waitFor();
await page.clock.setFixedTime(new Date('2030-01-14T10:00:00'));
await page.reload();
await page.getByRole('heading', { name: 'Easy walk today' }).waitFor();
await page.getByRole('button', { name: 'Mark done' }).click();
assert.equal((await rows(page, 'cardio')).filter((c) => c.minutes === 20).length, 1);
await page.getByRole('button', { name: 'Done', exact: true }).click();
await page.getByRole('button', { name: 'Mark done' }).waitFor();
assert.equal((await rows(page, 'cardio')).filter((c) => c.minutes === 20).length, 0);
await page.getByRole('button', { name: 'Mark done' }).click();
await page.getByRole('button', { name: 'Done', exact: true }).waitFor();
await tab('Progress');
// 20 lb and easy, then stepped up set by set and day by day: the app now suggests more.
assert.ok(Number(await page.locator('[data-change="weight:squat-bench"]').inputValue()) > 20);
for (const name of ['Today', 'Train', 'Food', 'Progress', 'Health']) {
  await tab(name);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(over <= 0, `${name} is ${over}px too wide`);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `r-${name}.png`), fullPage: true });
}
assert.deepEqual(errors, []);
await week.close();
console.log('Updates from 1.0.0 and 1.1.1 and the pretend week passed. Test data removed.');
