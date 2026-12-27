// Faults found by the independent review, checked in the real screens with made-up data.
import assert from 'node:assert/strict';
import { start, seed, rows } from './harness.js';
import { sample } from './sample.js';
import { addDays, todayIso } from '../src/generator.js';

const act = (page, spec) => page.evaluate((x) => { const b = document.createElement('button'); b.dataset.do = x; document.getElementById('view').append(b); b.click(); }, spec);
const nav = (page, name) => page.locator('#nav').getByRole('button', { name, exact: true }).click();
async function open(data = sample({ days: 30 })) {
  const app = await start();
  const page = await app.context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(app.url);
  await page.getByRole('button', { name: 'Create my plan' }).waitFor();
  await seed(page, data);
  await page.reload();
  await page.getByRole('heading', { name: /, Sam/ }).waitFor();
  return { app, page, errors };
}
const checks = {
  async 'comma, heavy weight, focus and pause'() {
    const { app, page, errors } = await open();
    await act(page, 'start:0');
    await act(page, 'workout.step:1');
    const log = page.locator('.dock').getByRole('button', { name: 'Log set' });
    await page.locator('.set-row.now .box').click();
    // The sheet has a name, and focus moves into it.
    await page.getByRole('dialog', { name: /^Set 1/ }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'sheet-title');
    await page.locator('[data-sheet="weight"]').fill('22,5');
    assert.equal(await page.locator('[data-sheet="weight"]').inputValue(), '22.5');
    await page.locator('[data-do="set.save"]').click();
    await page.locator('.set-row.saved').waitFor();
    assert.equal((await rows(page, 'sets')).filter((s) => s.weight === 22.5).length, 1);
    // Above the heaviest dumbbell: asks first, saves on the second tap.
    await page.locator('.set-row.now .box').click();
    await page.locator('[data-sheet="weight"]').fill('225');
    await page.locator('[data-do="set.save"]').click();
    await page.getByText('Tap again to save it anyway').waitFor();
    assert.equal((await rows(page, 'sets')).filter((s) => s.weight === 225).length, 0);
    await page.locator('[data-sheet="weight"]').fill('25');
    await page.locator('[data-do="set.save"]').click();
    await page.locator('.set-row.saved').nth(1).waitFor();
    // Focus stays on the main button after it was used.
    await act(page, 'workout.step:2');
    await log.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    if (await page.locator('dialog[open]').count()) { await page.locator('[data-sheet="weight"]').fill('20'); await page.locator('[data-do="set.save"]').click(); await page.waitForTimeout(300); }
    assert.ok(await page.evaluate(() => document.activeElement !== document.body));
    // Logging while paused starts the clock again.
    await act(page, 'workout.pause');
    await page.getByText('Paused.').waitFor();
    await page.locator('.set-row.now [aria-label^="Log set"]').click();
    await page.getByText('Paused.').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    await app.close();
  },
  async 'the reps-left question is in view, and swaps survive a change of place'() {
    const { app, page, errors } = await open();
    for (const height of [740, 824]) {
      await page.setViewportSize({ width: height === 740 ? 360 : 384, height });
      if (height === 740) await act(page, 'start:0');
      await page.locator('.steps-bar button').nth(1).click();
      await page.evaluate(() => scrollTo(0, 0));
      await page.locator('.dock').getByRole('button', { name: 'Log set' }).click();
      const chips = page.getByRole('group', { name: 'Reps left in the tank' });
      await chips.waitFor();
      const [low, dock] = await page.evaluate(() => [document.querySelector('.restrow .chips').getBoundingClientRect().bottom, document.querySelector('.dock button').getBoundingClientRect().top]);
      assert.ok(low <= dock, `${height}: the question ends at ${low}, the button starts at ${dock}`);
      await chips.getByRole('button', { name: '2', exact: true }).click();
      await chips.waitFor({ state: 'detached' });
    }
    const day = async () => (await rows(page, 'sessions')).find((s) => s.status === 'active').day.exercises.map((x) => x.exId);
    const before = await day();
    const from = before.find((id) => /press|push-up/.test(id));
    const to = from === 'flat-press' ? 'incline-press' : 'flat-press';
    for (const step of [`training.swap:${from}:${to}`, 'training.place:gym', 'training.place:home']) { await act(page, step); await page.waitForTimeout(250); }
    assert.ok((await day()).includes(to) && !(await day()).includes(from));
    // The same for a swap made at the gym.
    await act(page, 'training.place:gym'); await page.waitForTimeout(250);
    const machine = (await day()).find((id) => /leg-press|chest-press|pulldown|cable/.test(id));
    assert.ok(machine);
    for (const step of [`training.swap:${machine}:hammer-curl`, 'training.place:home', 'training.place:gym']) { await act(page, step); await page.waitForTimeout(250); }
    assert.ok(!(await day()).includes(machine));
    assert.deepEqual(errors, []);
    await app.close();
  },
  async 'a painful move stays out after a settings change'() {
    const data = sample({ days: 30 });
    const exId = 'one-arm-row';
    const with_ = data.sessions.filter((s) => s.status === 'done' && data.sets.some((x) => x.sessionId === s.id && x.exId === exId)).sort((a, b) => b.startedAt - a.startedAt).slice(0, 3);
    for (const s of with_) s.pain = { [exId]: { level: 2 } };
    const last = Math.max(...data.plans.map((p) => p.weekIndex));
    data.plans = data.plans.filter((p) => p.weekIndex < last);
    data.sessions = data.sessions.filter((s) => s.planId !== `week-${last}`);
    const { app, page, errors } = await open(data);
    const state = async () => ({ change: (await rows(page, 'changes')).find((c) => c.id === `week-${last}|swap:${exId}`)?.status, planned: (await rows(page, 'plans')).find((p) => p.weekIndex === last).days.some((d) => d.exercises.some((x) => x.exId === exId)) });
    assert.deepEqual(await state(), { change: 'accepted', planned: false });
    await act(page, 'go:settings');
    await page.locator('select[name="minutes"]').selectOption('40');
    await act(page, 'saveProfile');
    await page.waitForTimeout(700);
    assert.equal((await rows(page, 'plans')).find((p) => p.weekIndex === last).settings.minutes, 40);
    assert.deepEqual(await state(), { change: 'accepted', planned: false });
    assert.deepEqual(errors, []);
    await app.close();
  },
  async 'finishing after the week rolled over'() {
    const { app, page, errors } = await open(sample({ days: 28 }));
    const profile = (await rows(page, 'kv')).find((r) => r.key === 'profile');
    await act(page, 'start:0');
    await act(page, 'workout.step:1');
    await page.locator('.dock').getByRole('button', { name: 'Log set' }).click();
    await page.locator('.set-row.saved').waitFor();
    // The next week begins while the workout is open: the plan of the current week does not exist yet.
    const plans = (await rows(page, 'plans')).sort((a, b) => b.weekIndex - a.weekIndex);
    await page.evaluate(() => { const real = Date.now; const plus = 8 * 864e5; const D = Date; globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [real() + plus])); } static now() { return real() + plus; } }; });
    await act(page, 'finish');
    await page.getByText('Workout saved.').waitFor();
    await page.getByText('left open for a while').waitFor();
    await page.locator('dialog').getByRole('button', { name: 'Done' }).click();
    await nav(page, 'Train');
    await page.getByRole('heading', { name: `Week ${plans[0].weekIndex + 2}` }).waitFor();
    assert.ok(profile);
    assert.deepEqual(errors, []);
    await app.close();
  },
  async 'broken data still offers a way back'() {
    const { app, page } = await open();
    await page.waitForTimeout(1200); // the day's automatic copy
    const week = (await rows(page, 'plans')).sort((a, b) => b.weekIndex - a.weekIndex)[0].id;
    // A damaged file is refused.
    await act(page, 'go:settings');
    const good = await page.evaluate(() => 1) && Object.fromEntries(await Promise.all(['plans', 'kv'].map(async (s) => [s, await rows(page, s)])));
    await page.locator('input[data-change="import"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'fitness-app', schema: 3, stores: { ...good, plans: [{ id: week }] } })) });
    await page.getByText('damaged').first().waitFor();
    // Damage that is already inside: the app explains and restores a copy.
    await seed(page, { plans: [{ id: week }] });
    await page.reload();
    await page.getByRole('heading', { name: 'The app could not start' }).waitFor();
    await page.getByRole('button', { name: /^Restore the copy from (?!before)/ }).click();
    await page.getByRole('heading', { name: /, Sam/ }).waitFor();
    assert.equal((await rows(page, 'plans')).find((p) => p.id === week).days.length, 4);
    await app.close();
  },
  async 'kilograms in the main goal'() {
    const data = sample({ days: 30 });
    data.kv.find((r) => r.key === 'profile').value.bodyUnit = 'kg';
    const { app, page, errors } = await open(data);
    await act(page, 'goals.page');
    await page.getByText('Change goal').click();
    await page.getByText('Target weight (kg)').waitFor();
    assert.equal(await page.locator('[name="targetWeight"]').inputValue(), '83.9');
    await page.locator('[data-do="goals.save"]').click();
    await page.waitForTimeout(300);
    const saved = async () => (await rows(page, 'kv')).find((r) => r.key === 'goals').value.targetWeight;
    assert.equal(await saved(), 185); // unchanged on screen, unchanged in storage
    await page.getByText('Change goal').click();
    await page.locator('[name="targetWeight"]').fill('55,5');
    await page.locator('[data-do="goals.save"]').click();
    await page.getByText('underweight range').waitFor();
    assert.equal(await saved(), 122.36);
    assert.deepEqual(errors, []);
    await app.close();
  },
  async 'large text does not collide'() {
    const { app, page } = await open();
    await page.addStyleTag({ content: 'html{font-size:200%}' });
    for (const name of ['Today', 'Train', 'Food', 'Progress', 'Health']) {
      await nav(page, name);
      await page.waitForTimeout(300);
      const bad = await page.evaluate(() => {
        const out = [];
        if (document.documentElement.scrollWidth > innerWidth + 1) out.push('sideways scroll');
        for (const group of document.querySelectorAll('#nav,.seg,.macro,.titlerow')) {
          const r = [...group.children].map((x) => { const g = document.createRange(); g.selectNodeContents(x); return [g.getBoundingClientRect(), x.textContent]; });
          for (let i = 1; i < r.length; i++) if (r[i - 1][0].right > r[i][0].left + 1 && Math.abs(r[i - 1][0].top - r[i][0].top) < 20) out.push(`${r[i - 1][1]} / ${r[i][1]}`);
        }
        const mid = document.querySelector('.gauge .mid'); const macro = document.querySelector('.macro');
        if (mid && macro && mid.getBoundingClientRect().bottom > macro.getBoundingClientRect().top + 2) out.push('gauge over the bars');
        return out;
      });
      assert.deepEqual(bad, [], name);
    }
    await app.close();
  },
};
const results = await Promise.all(Object.entries(checks).map(([name, fn]) => fn().then(() => null, (e) => `${name}: ${e.stack}`)));
const bad = results.filter(Boolean);
if (bad.length) { console.error(bad.join('\n\n')); process.exit(1); }
console.log('Review checks passed. Test data removed.');
process.exit(0);
