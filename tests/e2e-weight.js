// Body weight and measurements in a phone-sized browser. All data is made up.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { addDays } from '../src/generator.js';
import { start, seed } from './harness.js';

const { url, context, close } = await start();
const shots = process.env.SHOTS;
const errors = [];
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = async (name) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: join(shots, `${name}.png`), fullPage: !name.includes('sheet') }); } };
const tab = (name) => page.locator('#nav').getByRole('button', { name, exact: true }).click();
const rows = (store) => page.evaluate((s) => new Promise((res) => {
  const open = indexedDB.open('fitness');
  open.onsuccess = () => { const r = open.result.transaction(s).objectStore(s).getAll(); r.onsuccess = () => { open.result.close(); res(r.result); }; };
}), store);
const sheet = page.locator('dialog[open]');
const value = page.locator('#weight-value');
const press = (name) => sheet.getByRole('button', { name, exact: true }).click();
const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.c,.stats>div')].every((c) => c.scrollWidth <= c.clientWidth)), 'page is wider than the screen');

try {
  await page.clock.setFixedTime(new Date('2031-03-03T10:00:00'));
  await page.goto(url);
  await page.getByRole('button', { name: 'Create my plan' }).click();
  await page.getByRole('button', { name: 'Start workout' }).waitFor();

  // Quick entry: nothing pre-filled, limits, save.
  await page.getByRole('button', { name: 'Log weight' }).first().click();
  assert.equal(await value.inputValue(), '');
  await page.getByText('Your first weigh-in').waitFor();
  await press('Save');
  await sheet.getByText('Enter your weight first.').waitFor();
  await value.fill('30');
  await press('Save');
  await sheet.getByText('Enter a weight from 50 to 700 lb.').waitFor();
  await value.fill('150.4');
  await sheet.getByLabel('Note').fill('made up <b>');
  await shot('weight-sheet');
  await press('Save');
  await page.getByText('Saved 150.4 lb').waitFor();
  assert.equal((await rows('weighins')).length, 1);
  assert.equal((await rows('body'))[0].weight, 150.4);

  // Same day: keep both, then replace.
  await page.getByRole('button', { name: 'Log weight' }).first().click();
  await page.getByText('Last: 150.4 lb').waitFor();
  await value.fill('151.4');
  await press('Save');
  await press('Keep both');
  await page.getByText('Saved 151.4 lb').waitFor();
  assert.equal((await rows('weighins')).length, 2);
  assert.equal((await rows('body'))[0].weight, 150.9);
  await page.getByRole('button', { name: 'Log weight' }).first().click();
  await value.fill('165');
  await press('Save');
  await sheet.getByText('more than 5%').waitFor();
  assert.equal((await rows('weighins')).length, 2);
  await value.fill('152');
  await press('Save');
  await press('Replace it');
  await page.getByText('Saved 152 lb').waitFor();
  assert.deepEqual((await rows('weighins')).map((w) => w.lb), [152]);

  // A big jump goes through on the second tap (and then still asks about the day).
  await page.getByRole('button', { name: 'Log weight' }).first().click();
  await value.fill('165');
  await press('Save');
  await press('Tap again to save');
  await sheet.getByText('already has a weigh-in').waitFor();
  await press('Cancel');
  assert.equal((await rows('weighins')).length, 1);

  // Made-up history, then the screen.
  const history = Array.from({ length: 60 }, (_, i) => ({ date: addDays('2031-03-01', -i), lb: Math.round((152 + i * 0.1 + (i % 3) * 0.4) * 10) / 10 })).filter((_, i) => i % 7 !== 3 && i !== 0);
  await seed(page, {
    weighins: history.map((h) => ({ id: `w-${h.date}`, date: h.date, at: null, lb: h.lb, note: '', source: 'manual', sourceId: null })),
    body: history.map((h) => ({ id: h.date, date: h.date, weight: h.lb, waist: h.date === '2031-02-20' ? 33 : null })),
    kv: [{ key: 'goals', value: { targetWeight: 145, targetDate: '2031-06-01', setAt: '2031-02-01', reason: '' } }],
  });
  await page.reload();
  await tab('Progress');
  await page.locator('#weight-card').getByRole('button', { name: 'Open' }).click();
  await page.locator('#weight-current').waitFor();
  await page.locator('#weight-chart svg.chart').waitFor();
  await page.locator('#weight-stats').getByText('145 lb').waitFor();
  await page.locator('#weight-compare').getByText('Not enough data yet').first().waitFor();
  await noOverflow();
  await shot('weight-page');
  for (const name of ['7D', '90D', '6M', '1Y', 'All', 'Dates']) await page.getByRole('group', { name: 'Period' }).getByRole('button', { name, exact: true }).click();
  await page.getByLabel('From').fill('2031-02-01');
  await page.locator('#weight-chart svg.chart').waitFor();

  // Edit from history without shifting the number, then switch units.
  const item = () => page.locator('#weight-history .item').first();
  await item().click();
  await page.getByRole('heading', { name: 'Edit weigh-in' }).waitFor();
  await sheet.getByRole('button', { name: 'kg', exact: true }).click();
  await page.waitForFunction(() => document.getElementById('weight-value').value === '68.9');
  await value.fill('69.5');
  await press('Save');
  await page.getByText('Saved 69.5 kg').waitFor();
  assert.match(await page.locator('#weight-current').innerText(), /^69\.5 kg$/);
  await noOverflow();

  // Delete needs a second tap.
  const before = (await rows('weighins')).length;
  await item().click();
  await press('Delete');
  assert.equal((await rows('weighins')).length, before);
  await press('Tap again to delete');
  await page.getByText('Weigh-in deleted.').waitFor();
  assert.equal((await rows('weighins')).length, before - 1);

  // Settings.
  await page.getByRole('button', { name: 'Back' }).click();
  await tab('Today');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#weight-settings').getByRole('button', { name: 'lb', exact: true }).click();
  await page.getByLabel('Daily weigh-in reminder').fill('07:00');
  await page.getByRole('button', { name: 'Turn reminder off' }).waitFor();
  assert.equal((await rows('kv')).find((r) => r.key === 'profile').value.weighReminder, '07:00');
  await noOverflow();

  // Measurements keep the saved waist.
  await tab('Progress');
  await page.locator('#body-card').getByRole('button', { name: 'Open' }).click();
  await page.locator('#body-date').fill('2031-02-20');
  await page.locator('#body-chest').fill('40');
  await page.locator('#body-bodyFat').fill('20');
  await page.getByRole('button', { name: 'Save measurements' }).click();
  await page.getByText('Pick where the body fat number came from.').waitFor();
  await page.locator('#body-source').selectOption('tape');
  await page.getByRole('button', { name: 'Save measurements' }).click();
  await page.getByText('Saved for Feb 20').waitFor();
  const row = (await rows('body')).find((r) => r.date === '2031-02-20');
  assert.equal(row.waist, 33);
  assert.equal(row.chest, 40);
  assert.equal(row.bodyFatSource, 'tape');
  assert.ok(row.weight > 0);
  await noOverflow();
  await shot('body-page');

  assert.deepEqual(errors, []);
  console.log('Weight end-to-end test passed.');
} finally {
  await close();
}
