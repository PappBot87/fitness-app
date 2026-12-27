// The Progress screen and progress photos in a phone-sized browser, with made-up values.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { start, seed } from './harness.js';

const { url, context, close } = await start();
const shots = process.env.SHOTS;
const errors = [];
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = (name, el) => shots && (el || page).screenshot({ path: join(shots, `${name}.png`), ...(el ? {} : { fullPage: true }) });
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
const tab = (name) => button(name, page.locator('#nav')).click();
const rows = (store) => page.evaluate((s) => new Promise((res) => {
  const open = indexedDB.open('fitness');
  open.onsuccess = () => {
    const get = open.result.transaction(s).objectStore(s).getAll();
    get.onsuccess = () => { open.result.close(); res(get.result); };
  };
}), store);
const day = (back) => page.evaluate((n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, back);

try {
  await page.goto(url);
  await button('Create my plan').click();

  // Empty states first: no invented numbers.
  await tab('Progress');
  await page.getByText('Not enough data yet. Finish a workout first.').waitFor();
  const summary = page.locator('#progress-summary');
  assert.equal(await summary.getByText('–', { exact: true }).count(), 1);
  await page.locator('#progress-bests').getByText('Not enough data yet.').waitFor();
  await shot('progress-empty');

  // Made-up history: a press that goes up, a side plank and one curl session.
  const sessions = [];
  const sets = [];
  const plan = { exercises: ['flat-press', 'side-plank', 'hammer-curl'].map((exId) => ({ exId, sets: 1, repMin: 8, repMax: 12, rest: 60, rir: 2 })), warmup: [], finisher: [], cooldown: [] };
  for (const [i, back] of [[0, 45], [1, 9], [2, 6], [3, 2]]) {
    const startedAt = Date.now() - back * 864e5;
    sessions.push({ id: `p${i}`, planId: 'old', dayIndex: i, date: await day(back), title: 'Full body A', day: plan, status: 'done', startedAt, finishedAt: startedAt + 45 * 60000, checks: {} });
    for (const [exId, weight, reps] of [['flat-press', 25 + i * 5, 10], ['side-plank', 0, 20 + i * 5]]) sets.push({ id: `p${i}|${exId}|1`, sessionId: `p${i}`, exId, n: 1, weight, reps, rir: 2, at: startedAt });
  }
  sets.push({ id: 'p0|hammer-curl|1', sessionId: 'p0', exId: 'hammer-curl', n: 1, weight: 10, reps: 10, rir: 2, at: 1 });
  await seed(page, { sessions, sets });
  await page.reload();
  await tab('Progress');

  // The most recent lift, its real top set and the change inside the range.
  const now = page.locator('#progress-now');
  const chart = page.locator('#progress-chart');
  assert.equal(await page.getByLabel('Exercise').inputValue(), 'flat-press');
  await now.getByText('40 lb').waitFor();
  await now.getByText('+10 lb').waitFor();
  assert.equal(await chart.locator('circle:not(.pin)').count(), 3);
  await summary.getByText('3', { exact: true }).waitFor();
  await summary.getByText('2h 15m').waitFor();
  await shot('progress-month');
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await now.getByText('+5 lb').waitFor();
  await page.getByRole('button', { name: '3M', exact: true }).click();
  await now.getByText('+15 lb').waitFor();
  await button('More ranges').click();
  await button('All time', page.locator('#sheet')).click();
  await page.locator('#progress-range').getByText('All time').waitFor();
  await button('More ranges').click();
  await button('Show these dates').click();
  await page.getByText('Pick a start date and a later end date.').waitFor();
  await page.getByLabel('From').fill(await day(3));
  await page.getByLabel('To', { exact: true }).fill(await day(0));
  await button('Show these dates').click();
  await chart.getByText('The chart needs 2 workouts').waitFor();
  assert.equal(await page.locator('#progress-change').count(), 0);
  await button('Month').click();
  await page.getByLabel('Exercise').selectOption('side-plank');
  await now.getByText('35 s').waitFor();
  await page.getByLabel('Exercise').selectOption('flat-press');

  // Estimate is labelled; a personal best opens its history.
  await page.getByText('Estimated one-rep max').click();
  await page.getByText('It is not a tested number').waitFor();
  await page.locator('#progress-bests').getByRole('button', { name: /bench press/ }).click();
  await page.locator('#sheet').getByRole('heading', { name: /bench press/ }).waitFor();
  await button('Close', page.locator('#sheet')).click();

  // Next working weights can be changed, and a past set can be corrected.
  await page.getByText('Next working weights').click();
  await page.locator('[data-change="weight:flat-press"]').fill('45');
  await page.locator('[data-change="weight:flat-press"]').blur();
  await page.waitForTimeout(300);
  assert.equal((await rows('kv')).find((r) => r.key === 'weight:flat-press').value.weight, 45);
  await page.getByText('Past workouts').click();
  assert.equal(await page.locator('.progress-workout').count(), 4);
  await page.locator('.progress-workout summary').first().click();
  await page.locator('[data-do="set.open:p3|flat-press|1"]').click();
  await page.locator('#sheet [data-sheet="weight"]').fill('42.5');
  await page.locator('#sheet [data-do="set.save"]').click();
  await now.getByText('42.5 lb').waitFor();
  assert.equal((await rows('sets')).find((r) => r.id === 'p3|flat-press|1').weight, 42.5);

  await page.getByText('Progress photos').click();

  // Photos: add two (one large), enlarge, compare, delete.
  const png = async (w, h, colour) => Buffer.from((await page.evaluate(([a, b, c]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: a, height: b });
    const g = canvas.getContext('2d');
    g.fillStyle = c;
    g.fillRect(0, 0, a, b);
    return canvas.toDataURL('image/png');
  }, [w, h, colour])).split(',')[1], 'base64');
  const input = page.locator('#progress-photo');
  await input.setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await page.getByText('That file could not be opened as a photo.').waitFor();
  await input.setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: await png(1500, 2000, '#468') });
  await page.locator('.progress-thumb').waitFor();
  await input.setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: await png(60, 80, '#864') });
  await page.locator('#progress-compare').waitFor();
  const photos = await rows('photos');
  assert.ok(photos.every((p) => p.image.startsWith('data:image/jpeg')));
  const size = await page.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); return [i.width, i.height]; }, photos[0].image);
  assert.deepEqual(size, [750, 1000]);
  await page.locator('.progress-thumb').first().click();
  await page.locator('#progress-big').waitFor();
  await shot('progress-full');
  await button('Delete', page.locator('#progress-big')).click();
  await button('Tap again to delete').click();
  await page.locator('#progress-big').waitFor({ state: 'detached' });
  assert.equal((await rows('photos')).length, 1);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page is too wide');

  assert.deepEqual(errors, []);
  console.log('progress e2e passed');
} finally {
  await close();
}
