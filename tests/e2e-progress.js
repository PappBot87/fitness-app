// Body weight and progress photos in a phone-sized browser, with made-up values.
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

  // Today card: validate, save, edit.
  const today = page.locator('#progress-today');
  await shot('today-empty', today);
  await button('Save weight', today).click();
  await today.getByText('Enter your weight first.').waitFor();
  await today.locator('input').fill('10');
  await button('Save weight', today).click();
  await today.getByText('Enter a weight from 50 to 700 lb.').waitFor();
  await today.locator('input').fill('151');
  await button('Save weight', today).click();
  await today.getByText('151 lb').waitFor();
  await button('Edit', today).click();
  await today.locator('input').fill('150.5');
  await button('Save weight', today).click();
  await today.getByText('150.5 lb').waitFor();
  await shot('today-saved', today);
  await page.reload();
  await today.getByText('150.5 lb').waitFor();

  await tab('Progress');
  await page.getByText('Not enough data yet. Finish a workout first.').waitFor();
  await shot('progress-empty');

  // Waist on the same day keeps the weight.
  const form = page.locator('#progress-form');
  await form.getByLabel('Weight (lb)').fill('');
  await form.getByLabel('Waist (inches)').fill('99');
  await button('Save entry').click();
  await form.getByText('Enter a waist from 20 to 80 inches.').waitFor();
  await form.getByLabel('Waist (inches)').fill('32');
  await button('Save entry').click();
  await form.getByText('Saved for').waitFor();
  let body = await rows('body');
  assert.deepEqual([body.length, body[0].weight, body[0].waist], [1, 150.5, 32]);

  // A past day, then edit and two-tap delete it.
  const past = await day(3);
  await form.getByLabel('Date').fill(past);
  assert.equal(await form.getByLabel('Waist (inches)').inputValue(), '');
  await form.getByLabel('Weight (lb)').fill('153');
  await button('Save entry').click();
  await page.locator('.progress-entry').nth(1).waitFor();
  await button('Edit', page.locator('.progress-entry').nth(1)).click();
  assert.equal(await form.getByLabel('Weight (lb)').inputValue(), '153');
  await button('Delete', page.locator('.progress-entry').nth(1)).click();
  await button('Tap again to delete').waitFor();
  assert.equal((await rows('body')).length, 2);
  await button('Tap again to delete').click();
  await page.waitForFunction(() => document.querySelectorAll('.progress-entry').length === 1);
  assert.equal((await rows('body')).length, 1);

  // History for the chart and strength cards.
  const history = [];
  for (let i = 1; i <= 8; i++) history.push({ id: await day(i * 3), date: await day(i * 3), weight: 150 + i * 0.6 + (i % 2), waist: null });
  const sessions = [];
  const sets = [];
  for (const [i, back] of [[0, 9], [1, 6], [2, 2]]) {
    sessions.push({ id: `p${i}`, planId: 'old', dayIndex: i, date: await day(back), title: 'Full body A', day: { exercises: [] }, status: 'done', startedAt: i + 1, finishedAt: i + 2, checks: {} });
    for (const [exId, weight, reps] of [['flat-press', 30 + i * 5, 10], ['side-plank', 0, 20 + i * 5]]) sets.push({ id: `p${i}|${exId}|1`, sessionId: `p${i}`, exId, n: 1, weight, reps, rir: 2, at: 1 });
  }
  sets.push({ id: 'p0|hammer-curl|1', sessionId: 'p0', exId: 'hammer-curl', n: 1, weight: 10, reps: 10, rir: 2, at: 1 });
  await seed(page, { body: history, sessions, sets });
  await page.reload();
  await tab('Progress');
  await page.locator('#progress-chart').waitFor();
  assert.equal(await page.locator('#progress-chart circle').count(), 9);
  await page.getByText('Do this one in 2 workouts.').waitFor();
  assert.equal(await page.locator('.progress-lift').count(), 3);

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
