// 1) A phone running the first release updates to this version without losing data.
// 2) A pretend week: train, weigh in, eat, walk, check in, and get an adapted next week.
import assert from 'node:assert/strict';
import { cpSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { start } from './harness.js';
import { APP_VERSION } from '../src/version.js';

const FIRST_RELEASE = '1.0.0';
const app = await start();
const { context, url, site, work } = app;
const errors = [];
const watch = (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); };

const swap = (from) => { for (const f of ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'src', 'assets']) { rmSync(join(site, f), { recursive: true, force: true }); cpSync(join(from, f), join(site, f), { recursive: true }); } };
const old = join(work, 'old');
execSync(`mkdir -p ${old} && git archive ${process.env.FIRST || 'stage-a'} | tar x -C ${old}`);
swap(old);
let page = await context.newPage();
watch(page);
await page.goto(url);
await page.getByRole('button', { name: 'Create my plan' }).click();
await page.evaluate(() => navigator.serviceWorker.ready);
await page.getByRole('button', { name: 'Settings', exact: true }).click();
await page.getByText(`Version ${FIRST_RELEASE}`).waitFor();
await page.getByRole('button', { name: 'Today', exact: true }).click();
await page.getByRole('button', { name: 'Start workout' }).click();
const set = page.locator('.set').first();
await set.getByLabel('lb', { exact: true }).fill('35');
await set.getByRole('button', { name: '3', exact: true }).click();
await set.getByRole('button', { name: 'Save set' }).click();
await page.locator('.set.done').waitFor();

// The update arrives mid-workout: nothing reloads and nothing is offered until the workout ends.
swap('.');
await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting, null, { timeout: 20000 });
assert.equal(await page.getByText('An update is ready').count(), 0);
assert.equal(await page.locator('.set.done').count(), 1);
await page.getByRole('button', { name: 'Finish workout' }).click();
await page.getByRole('button', { name: 'Update now' }).click();
await page.getByRole('button', { name: 'Food', exact: true }).waitFor({ timeout: 20000 });
await page.getByRole('button', { name: 'Settings', exact: true }).click();
await page.getByText(`Version ${APP_VERSION}`).waitFor();
const kept = await page.evaluate(() => new Promise((res) => { const o = indexedDB.open('fitness'); o.onsuccess = () => { const q = o.result.transaction('sets').objectStore('sets').getAll(); q.onsuccess = () => { o.result.close(); res(q.result); }; }; }));
assert.deepEqual(kept.map((s) => [s.weight, s.reps, s.rir]), [[35, 8, 3]]);
await page.close();
await app.close();

// ---------- pretend week ----------
const week = await start();
page = await week.context.newPage();
watch(page);
await page.clock.install({ time: new Date('2030-01-06T14:00:00') });
await page.goto(week.url);
await page.getByRole('button', { name: 'Create my plan' }).click();
const tab = (name) => page.getByRole('button', { name, exact: true }).click();
for (const [i, day] of ['2030-01-06', '2030-01-08', '2030-01-10', '2030-01-12'].entries()) {
  await page.clock.setFixedTime(new Date(`${day}T14:00:00`));
  await page.reload();
  await page.getByRole('button', { name: 'Start workout' }).click();
  const rows = page.locator('.set');
  await rows.first().waitFor();
  const n = await rows.count();
  assert.equal(n, 12);
  for (let k = 0; k < n; k++) {
    const row = rows.nth(k);
    const lb = row.getByLabel('lb', { exact: true });
    if (await lb.count() && !(await lb.inputValue())) await lb.fill('20');
    await row.getByRole('button', { name: '4+' }).click();
    await row.getByRole('button', { name: 'Save set' }).click();
    await page.locator('.set.done').nth(k).waitFor();
  }
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await page.getByText('You earned 160 XP').waitFor();
  if (i === 0) assert.equal(await page.locator('#nav').isVisible(), true);
}
await tab('Week');
assert.equal(await page.getByText('Done', { exact: true }).count(), 4);
await page.clock.setFixedTime(new Date('2030-01-13T14:00:00'));
await page.reload();
await tab('Week');
await page.getByRole('heading', { name: 'Week 2' }).waitFor();
await page.getByText('Why this week looks like this').waitFor();
await page.getByText('the walk is 1 minute longer').waitFor();
await page.getByRole('heading', { name: 'Rest-day walks' }).waitFor();
await page.clock.setFixedTime(new Date('2030-01-14T10:00:00'));
await page.reload();
await page.getByRole('heading', { name: 'Easy walk today' }).waitFor();
await page.getByRole('button', { name: 'Mark done' }).click();
await page.locator('.training-entry').getByText('20 min, easy').waitFor();
await page.getByRole('button', { name: 'Done', exact: true }).click();
await page.getByRole('button', { name: 'Mark done' }).waitFor();
assert.equal(await page.locator('.training-entry').getByText('20 min, easy').count(), 0);
await page.getByRole('button', { name: 'Mark done' }).click();
await page.getByRole('button', { name: 'Done', exact: true }).waitFor();
await tab('Progress');
// 20 lb and easy, then stepped up set by set and day by day: the app now suggests more.
assert.ok(Number(await page.locator('[data-change="weight:squat-bench"]').inputValue()) > 20);
for (const name of ['Today', 'Week', 'Food', 'Progress', 'Settings']) {
  await tab(name);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(over <= 0, `${name} is ${over}px too wide`);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `r-${name}.png`), fullPage: true });
}
assert.deepEqual(errors, []);
await week.close();
console.log('Update from the first release and pretend week passed. Test data removed.');
