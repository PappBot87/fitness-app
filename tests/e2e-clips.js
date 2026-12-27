// Exercise clips: play and loop with no internet, and fall back to the drawing if a clip fails.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { EXERCISES } from '../src/exercises.js';
import { start } from './harness.js';

const ids = EXERCISES.filter((e) => e.clip).map((e) => e.id);
if (!ids.length) { console.log('no clips yet, nothing to test'); process.exit(0); }
const { url, context, close } = await start();
const page = await context.newPage();
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const open = async (id) => {
  const box = page.locator(`#app details, main details`).filter({ has: page.locator(`[data-clip="${id}"]`) }).first();
  if (!await box.evaluate((d) => d.open)) await box.locator('summary').first().click();
  const video = box.locator('video');
  await video.scrollIntoViewIfNeeded();
  return video;
};
try {
  await page.goto(url);
  await page.getByRole('button', { name: 'Create my plan' }).click();
  await page.getByRole('button', { name: 'Start workout' }).waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Start workout' }).click();
  await page.locator('#ex-squat-bench').waitFor(); // the Today page has the same clips
  const shown = await page.locator('[data-clip]').evaluateAll((v) => v.map((x) => x.dataset.clip));
  assert.deepEqual([...new Set(shown)].sort(), [...ids].sort(), 'every clip belongs to the first workout');
  for (const id of ids) {
    const video = await open(id);
    // Skip near the end by playing fast, then see it start again.
    const looped = await video.evaluate((v) => new Promise((res) => {
      let last = 0;
      v.playbackRate = 8;
      const timer = setInterval(() => { if (v.currentTime < last) { clearInterval(timer); res(true); } last = v.currentTime; }, 20);
      setTimeout(() => { clearInterval(timer); res(false); }, 6000);
    }));
    assert.ok(looped, `${id} plays and loops offline`);
    if (process.env.SHOTS && id === ids[0]) await page.screenshot({ path: join(process.env.SHOTS, 'clip.png') });
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const video = await open(ids[0]);
  await video.evaluate((v) => { v.src = 'assets/clips/missing.mp4'; });
  await page.waitForFunction((id) => !document.querySelector(`[data-clip="${id}"]`), ids[0]);
  assert.ok(await page.getByAltText('Dumbbell squat to bench, first position').isVisible());
  assert.deepEqual(errors, []);
  console.log('clips e2e passed');
} finally { await close(); }
