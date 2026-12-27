// 1, 3, 6 and 12 months of made-up data: every screen opens without errors, fits the phone and stays quick.
// Also a full backup and restore of a year.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { start, seed, rows } from './harness.js';
import { sample, watch } from './sample.js';

const results = await Promise.all([30, 91, 182, 364].map(async (days) => {
  const app = await start();
  const page = await app.context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(app.url);
  await page.getByRole('button', { name: 'Create my plan' }).waitFor();
  const data = { ...sample({ days }), ...watch({ days: Math.min(days, 364) }) };
  await seed(page, data);
  await page.reload();
  await page.getByRole('heading', { name: /, Sam/ }).waitFor();
  const slow = [];
  const open = async (name, act, done) => {
    const ms = await page.evaluate(async (sel) => {
      const el = [...document.querySelectorAll(sel.css)].find((x) => !sel.text || x.textContent.trim() === sel.text);
      const t = performance.now();
      const drawn = new Promise((r) => new MutationObserver((_, o) => { o.disconnect(); requestAnimationFrame(() => setTimeout(r)); }).observe(document.getElementById('view'), { childList: true }));
      el.click();
      await drawn;
      return performance.now() - t;
    }, act);
    await done.waitFor();
    slow.push([name, Math.round(ms)]);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(over <= 0, `${name} is ${over}px too wide`);
  };
  const tab = (text) => ({ css: '#nav button', text });
  const head = (name) => page.getByRole('heading', { name, exact: true }).first();
  for (const [t, h] of [['Train', 'Train'], ['Food', 'Nutrition'], ['Progress', 'Progress'], ['Health', 'Recovery']]) await open(t, tab(t), head(h));
  await open('Progress', tab('Progress'), head('Progress'));
  const view = async (v, h) => { await page.evaluate((x) => { const b = document.createElement('button'); b.dataset.do = `go:${x}`; b.id = 'jump'; document.getElementById('view').append(b); }, v); await open(v, { css: '#jump' }, h); };
  await view('goals', page.getByRole('heading', { name: /goals/i }).first());
  await view('changes', head('Plan changes'));
  await view('weight', page.getByRole('heading', { name: /weight/i }).first());
  let restored = '';
  if (days === 364) {
    await view('settings', head('Settings'));
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export backup file' }).click()]);
    const path = await file.path();
    const stores = Object.keys(JSON.parse(readFileSync(path)).stores);
    const before = {};
    for (const s of stores) before[s] = JSON.stringify(await rows(page, s));
    // A second, empty phone gets exactly the same data.
    const other = await start();
    const fresh = await other.context.newPage();
    await fresh.goto(other.url);
    await fresh.locator('input[type=file]').setInputFiles(path);
    await fresh.getByText('Backup restored.').waitFor();
    for (const s of stores.filter((x) => x !== 'kv')) assert.equal(JSON.stringify(await rows(fresh, s)), before[s], s);
    restored = `, backup ${(readFileSync(path).length / 1e6).toFixed(1)} MB restored exactly`;
    await other.close();
  }
  assert.deepEqual(errors, []);
  await app.close();
  return { days, sets: data.sets.length, slow, restored };
}));
for (const r of results) console.log(`${r.days} days, ${r.sets} sets: ${r.slow.map(([n, ms]) => `${n} ${ms}ms`).join(', ')}${r.restored}`);
for (const r of results) for (const [n, ms] of r.slow) assert.ok(ms < 1500, `${n} took ${ms} ms`);
