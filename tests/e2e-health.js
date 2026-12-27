// The Recovery screen and the watch import. All data is made up and lives in a throwaway browser profile.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { start, seed } from './harness.js';

const { url, context, work, close } = await start();
const shots = process.env.SHOTS;
const errors = [];
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(url);
const rows = (store) => page.evaluate((s) => new Promise((res) => {
  const open = indexedDB.open('fitness');
  open.onsuccess = () => {
    const req = open.result.transaction(s).objectStore(s).getAll();
    req.onsuccess = () => { open.result.close(); res(req.result); };
  };
}), store);
const tab = (name) => page.locator('#nav').getByRole('button', { name, exact: true }).click();
const day = (back) => page.evaluate((n) => { const d = new Date(Date.now() - n * 864e5); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }, back);

await page.getByRole('button', { name: 'Create my plan' }).click();
await page.getByRole('button', { name: 'Start workout' }).waitFor();

// Nothing imported: not connected, quiet empty states, no charts.
await tab('Health');
await page.getByRole('heading', { name: 'Recovery' }).waitFor();
const device = page.locator('#health-device');
await device.getByText('Not connected').waitFor();
await page.getByText('No sleep data yet.').waitFor();
await page.getByText('Not enough data yet', { exact: true }).waitFor();
assert.equal(await page.locator('#health-sleep svg.chart, #health-rhr svg.chart, #health-steps svg.chart, #health-more').count(), 0);

// The Garmin button on Today opens the device sheet when no sync route exists.
await tab('Today');
await page.getByRole('button', { name: 'Garmin' }).click();
const sheet = page.locator('#sheet');
await sheet.getByText('Last sync: never.').waitFor();
assert.equal(await sheet.getByText('Not connected yet').count(), 14);

// A broken paste changes nothing and keeps the text.
await sheet.getByLabel('Or paste the watch data').fill('{"app":"fitapp-garmin","days":[');
await sheet.getByRole('button', { name: 'Import pasted data' }).click();
await sheet.getByText('not complete watch data').waitFor();
assert.equal((await rows('health')).length, 0);
assert.ok(await sheet.getByLabel('Or paste the watch data').inputValue());

// Import a file with one partial day and one bad value.
const syncedAt = await page.evaluate(() => new Date().toISOString());
const payload = { app: 'fitapp-garmin', v: 1, device: 'Test watch', syncedAt, days: [{ date: await day(1), restingHr: 61, steps: 4000 }, { date: await day(0), steps: 1234, restingHr: 999, sleep: { awake: 20, rem: 90, light: 240, deep: 60 } }] };
const file = join(work, 'watch.json');
writeFileSync(file, JSON.stringify(payload));
await sheet.locator('input[type=file]').setInputFiles(file);
await sheet.getByText('Imported 2 days.').waitFor();
await sheet.getByText('restingHr looks wrong').waitFor();
assert.ok(await sheet.getByText('Not in this import').count() > 5);
if (shots) await page.screenshot({ path: join(shots, 'health-imported.png') });
await sheet.getByRole('button', { name: 'Close' }).click();
await tab('Health');
await device.getByText(/^Synced /).waitFor();
await device.getByText('Test watch').waitFor();
await page.locator('#health-sleep').getByText('6h 30m').waitFor();
await page.locator('#health-sleep').getByText('totals only').waitFor();
await page.locator('#health-steps').getByText('No hourly steps received.').waitFor();

// The bridge function returns counts and never duplicates.
assert.deepEqual(await page.evaluate((p) => window.fitappGarminImport(p), payload), { accepted: 2, skipped: 0, problems: [`${payload.days[1].date}: restingHr looks wrong and was left out`] });
assert.equal((await rows('health')).length, 2);

// History.
await page.locator('#health-rhr').click();
await sheet.getByRole('button', { name: '90 days' }).click();
await sheet.getByText('Average 61 bpm over 1 day with data.').waitFor();
await sheet.getByRole('button', { name: 'Close' }).click();

// Check-in: saved on tap, merged into the day, the shoulder warning shows.
await seed(page, { daily: [{ id: await day(0), date: await day(0), creatine: true, shake: false, sleep: null, feel: null }] });
await page.reload();
await tab('Health');
const checkin = page.locator('#health-checkin');
await checkin.getByRole('button', { name: 'Good' }).click();
await checkin.getByText('More about today').click();
for (const [group, value] of [['Sleep quality', '4'], ['Energy', '3'], ['Mood', '5'], ['Fatigue', '2'], ['Muscle soreness', '2'], ['Shoulder discomfort', 'Moderate']]) {
  await checkin.getByRole('group', { name: group }).getByRole('button', { name: value, exact: true }).click();
}
await page.locator('#health-advice').getByText('Avoid pressing and raising moves').waitFor();
const [d] = await rows('daily');
assert.deepEqual([d.creatine, d.feel, d.sleep, d.energy, d.mood, d.fatigue, d.soreness, d.sore, d.shoulder, d.pain], [true, 4, 4, 3, 5, 2, 2, false, 2, 2]);
assert.equal(await checkin.getByRole('button', { name: 'Good' }).getAttribute('aria-pressed'), 'true');
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
assert.ok(await page.locator('#view button:visible').evaluateAll((list) => list.every((b) => b.getBoundingClientRect().height >= 40)));

// With a sync route set up, the Garmin button runs it instead of opening the sheet.
await page.evaluate(() => { window.fitappGarmin = { sync: () => { window.synced = true; } }; });
await tab('Today');
await page.getByRole('button', { name: 'Garmin' }).click();
await page.waitForFunction(() => window.synced);
assert.equal(await sheet.evaluate((el) => el.open), false);

assert.deepEqual(errors, []);
await close();
console.log('Health checks passed. Test data removed.');
