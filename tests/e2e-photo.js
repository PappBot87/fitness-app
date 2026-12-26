// Photo estimates in a phone-sized browser. The real backend code runs here with a stand-in AI service.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import worker from '../backend/worker.js';
import { start } from './harness.js';

const { url, context, close } = await start();
const shots = process.env.SHOTS;
const page = await context.newPage();
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = async (name) => shots && page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
const button = (name) => page.getByRole('button', { name, exact: true });
const tab = (name) => page.locator('#nav').getByRole('button', { name }).click();
const store = new Map();
const env = { ANTHROPIC_API_KEY: 'made-up-key', APP_CODE: 'made-up-test-code', USAGE: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } } };
let posts = 0;
let release = null;
let answer = { is_food: true, name: 'Test bowl', items: ['rice, about 1 cup', 'chicken, about 5 oz'], kcal: 620, kcal_low: 500, kcal_high: 750, protein_g: 42 };
globalThis.fetch = async () => {
  if (release) await release;
  return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }], usage: { input_tokens: 1500, output_tokens: 500 } }));
};
await context.route('https://food.example.workers.dev/**', async (route) => {
  const q = route.request();
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' };
  if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  if (q.method() === 'POST') posts += 1;
  const res = await worker.fetch(new Request(q.url(), { method: q.method(), headers: { origin: 'https://pappbot87.github.io', authorization: (await q.allHeaders()).authorization }, body: q.postData() ?? undefined }), env);
  await route.fulfill({ status: res.status, headers: { 'content-type': 'application/json', ...cors }, body: await res.text() });
});
const addPhoto = async () => { await page.locator('#meals-photo').setInputFiles('assets/icons/icon-192.png'); await page.locator('#meals-form img').waitFor(); };

try {
  await page.goto(url);
  await button('Create my plan').click();
  await button('Start workout').waitFor();

  // Not set up: photos still work and nothing is offered or sent.
  await tab('Food');
  await addPhoto();
  assert.equal(await button('Estimate calories').count(), 0);
  await page.getByText('The photo stays on this phone.').waitFor();

  // Setup checks, consent and the free connection check
  await tab('Settings');
  await page.getByText('Set up', { exact: true }).click();
  await page.locator('#photo-url').fill('food.example.workers.dev');
  await page.locator('#photo-code').fill('sk-made-up-looking-key');
  await button('Save and check').click();
  await page.getByText('That looks like an AI key.').waitFor();
  await page.locator('#photo-code').fill('made-up-test-code');
  await button('Save and check').click();
  await page.getByText('Tick the box if you agree').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('photo-ai')), null);
  assert.equal(await page.locator('#photo-url').inputValue(), 'food.example.workers.dev');
  await page.locator('#photo-agree').check();
  await button('Save and check').click();
  await page.getByText('Working. $0.00 of $5.00 used this month').waitFor();
  assert.equal(posts, 0);
  await shot('photo-settings');

  // Estimate fills the form, saves nothing by itself
  await tab('Food');
  if (!await page.locator('#meals-form img').count()) await addPhoto();
  assert.equal(posts, 0, 'attaching a photo sends nothing');
  await button('Estimate calories').click();
  await page.getByText('About 500 to 750 calories').waitFor();
  assert.equal(await page.locator('#meals-kcal').inputValue(), '620');
  assert.equal(await page.locator('#meals-name').inputValue(), 'Test bowl');
  assert.equal(await page.locator('[data-food]').count(), 0);
  await shot('photo-estimate');
  await page.locator('#meals-kcal').fill('600');
  await button('Add food').click();
  await page.locator('[data-food]').getByText('600 calories').waitFor();

  // A slow answer must not hold up a workout or change the screen.
  let go;
  release = new Promise((r) => { go = r; });
  await addPhoto();
  await button('Estimate calories').click();
  await page.getByText('Estimating.').waitFor();
  await tab('Today');
  await button('Start workout').click();
  await page.locator('[data-do^="save:"]').first().waitFor();
  const row = page.locator('.set').first();
  const inputs = row.locator('input[type=number]');
  for (let i = 0; i < await inputs.count(); i += 1) await inputs.nth(i).fill('10');
  await row.locator('[data-do^="rir:"]').nth(1).click();
  await row.getByRole('button', { name: 'Save set' }).click();
  await page.getByRole('button', { name: 'Update set' }).first().waitFor();
  go();
  release = null;
  await page.waitForTimeout(500);
  assert.ok(await page.getByRole('button', { name: 'Update set' }).first().isVisible());
  await tab('Food');
  await page.getByText('About 500 to 750 calories').waitFor();
  assert.equal(await page.locator('#meals-kcal').inputValue(), '620');

  // No food, spending limit, no internet: the form still works by typing.
  answer = { ...answer, is_food: false };
  await button('Estimate calories').click();
  await page.getByText('No food found').waitFor();
  store.set(`spent:${new Date().toISOString().slice(0, 7)}`, '5');
  await button('Estimate calories').click();
  await page.getByText('Your spending limit is reached').waitFor();
  await context.unroute('https://food.example.workers.dev/**');
  await context.route('https://food.example.workers.dev/**', (r) => r.abort());
  await button('Estimate calories').click();
  await page.getByText('No answer from your backend.').waitFor();
  await page.locator('#meals-name').fill('Typed meal');
  await page.locator('#meals-kcal').fill('300');
  await button('Add food').click();
  await page.locator('[data-food]').filter({ hasText: 'Typed meal' }).waitFor();

  // The code is never in a backup, and turning it off removes it.
  await tab('Settings');
  const [file] = await Promise.all([page.waitForEvent('download'), button('Export backup file').click()]);
  const { readFileSync } = await import('node:fs');
  assert.ok(!readFileSync(await file.path(), 'utf8').includes('made-up-test-code'));
  await button('Turn off photo estimates').click();
  await page.getByText('Photo estimates are off.').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('photo-ai')), null);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log('photo e2e passed');
} finally { await close(); }
