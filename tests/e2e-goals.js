// Goals, countdown, weekly check-in and reports in a phone-sized browser. All data is made up.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addDays } from '../src/generator.js';
import { start, seed } from './harness.js';

const { url, context, close } = await start();
const shots = process.env.SHOTS;
const errors = [];
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = (name, locator) => shots && (locator || page).screenshot({ path: join(shots, `${name}.png`) });
const tab = (name) => page.locator('#nav').getByRole('button', { name }).click();
const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.c')].every((c) => c.scrollWidth <= c.clientWidth)), 'page is wider than the screen');

try {
  await page.clock.setFixedTime(new Date('2031-03-03T10:00:00'));
  await page.goto(url);
  await page.getByRole('button', { name: 'Create my plan' }).click();
  await page.getByRole('button', { name: 'Start workout' }).waitFor();
  assert.equal(await page.locator('#goals-countdown').count(), 0);

  // Empty states, then set a goal.
  await tab('Progress');
  await page.getByRole('button', { name: 'Monthly report' }).click();
  await page.getByText('Nothing was logged in this period.').waitFor();
  await tab('Progress');
  await page.locator('#goals-row').getByText('Set your first goal').waitFor();
  await page.locator('#goals-row').click();
  await shot('goals-empty');
  await page.getByRole('button', { name: 'Save goal' }).click();
  await page.getByText('Add a date, a weight or a waist size first.').waitFor();
  await page.getByLabel('What is the goal for?').fill('Made up event <b>');
  await page.getByLabel('Goal date').fill('2031-04-14');
  await page.getByLabel('Target weight (lb)').fill('180');
  await page.getByLabel('Target waist (in)').fill('34');
  await page.getByRole('button', { name: 'Save goal' }).click();
  await page.getByText('Goal saved.').waitFor();
  assert.equal(await page.getByLabel('Goal date').isVisible(), false);
  await tab('Today');
  const card = page.locator('#goals-countdown');
  await card.getByText('42 days to go').waitFor();
  await card.getByText('Made up event <b>').waitFor();

  // A month of made-up history: two workouts a week.
  const stores = { sessions: [], sets: [], body: [], food: [], cardio: [], daily: [], photos: [] };
  const image = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="3" height="4"><rect width="3" height="4" fill="gray"/></svg>';
  [0, 3, 7, 10, 14, 17, 21, 24].forEach((offset, i) => {
    const date = addDays('2031-03-03', offset);
    const id = `seed-${i}`;
    stores.sessions.push({ id, planId: 'x', dayIndex: i % 4, date, title: 'Full body A', day: { exercises: [] }, status: 'done', startedAt: i + 1, checks: {} });
    stores.sets.push({ id: `${id}|flat-press|1`, sessionId: id, exId: 'flat-press', n: 1, weight: 20 + 5 * Math.floor(i / 3), reps: 10, rir: 3, at: i });
    stores.body.push({ id: date, date, weight: 200 - i * 0.7, waist: 38 - i * 0.2 });
    stores.food.push({ id: `f${i}`, date, at: i, name: 'Meal', kcal: 2100, protein: 150, photo: null });
    stores.cardio.push({ id: `c${i}`, date, at: i, kind: 'walk', minutes: 15 + i, effort: 'easy', distance: null, avgHr: null, sessionId: id });
    stores.daily.push({ id: date, date, creatine: false, shake: false, sleep: 4, feel: 4, sore: false });
  });
  stores.photos.push({ id: 'p1', date: '2031-03-03', at: 1, image }, { id: 'p2', date: '2031-03-24', at: 2, image });
  await seed(page, stores);

  // Last day of the fourth week: check in.
  await page.clock.setFixedTime(new Date('2031-03-30T18:00:00'));
  await page.reload();
  await page.locator('#goals-countdown').getByText('15 days to go').waitFor();
  await shot('goals-today');
  await tab('Train');
  const week = page.locator('#goals-week-2031-03-24');
  await week.getByRole('button', { name: 'Save check-in' }).click();
  await week.getByText('Pick energy, hunger and stress first.').waitFor();
  await shot('goals-checkin-form', week);
  for (const [label, value] of [['Energy', '4'], ['Hunger', '3'], ['Stress', '2']]) await week.getByLabel(label).selectOption(value);
  await week.getByLabel('What got in the way?').fill('A busy made-up week <script>');
  await week.getByRole('button', { name: 'Save check-in' }).click();
  await week.getByText('2 of 4 planned').waitFor();
  await page.reload();
  await tab('Train');
  await week.getByText('In the way: A busy made-up week <script>').waitFor();
  assert.equal(await week.getByLabel('Energy').isVisible(), false);
  await noOverflow();
  await shot('goals-checkin', week);

  // Reports were saved for the finished weeks when the app opened.
  const rows = (store) => page.evaluate((s) => new Promise((res) => {
    const open = indexedDB.open('fitness');
    open.onsuccess = () => {
      const get = open.result.transaction(s).objectStore(s).getAll();
      get.onsuccess = () => { open.result.close(); res(get.result); };
    };
  }), store);
  const saved = await rows('reports');
  assert.ok(saved.some((r) => r.id === 'report-week-2031-03-17' && r.seen === false), 'last week was not saved');
  assert.ok(saved.some((r) => r.id === 'checkin-2031-03-24'), 'the check-in row changed');

  // The bell points to last week's report, once.
  await tab('Today');
  await page.getByRole('button', { name: 'Notifications' }).click();
  await page.locator('#sheet').getByRole('button', { name: /Your weekly report is ready/ }).click();
  await page.getByRole('heading', { name: 'Weekly report' }).waitFor();
  const section = (name) => page.locator('.report-section').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await section('Training').getByText('Workouts done').waitFor();
  await section('Activity and recovery').getByText('Not enough data yet').first().waitFor();
  assert.equal((await rows('reports')).find((r) => r.id === 'report-week-2031-03-17').seen, true);
  await noOverflow();
  await shot('goals-report-week');
  assert.equal(await page.locator('#report-changed').count(), 0);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as a text file' }).click()]);
  assert.equal(download.suggestedFilename(), 'fitapp-week-2031-03-17.txt');
  const text = readFileSync(await download.path(), 'utf8');
  assert.match(text, /TRAINING/);
  assert.match(text, /Average daily steps: Not enough data yet/);

  // A later correction is marked, and the first version is kept.
  await seed(page, { cardio: [{ id: 'late', date: '2031-03-18', at: 9, kind: 'walk', minutes: 30, effort: 'easy', distance: null, avgHr: null, sessionId: null }] });
  await page.reload();
  await tab('Progress');
  await page.getByRole('button', { name: 'Monthly report' }).click();
  await page.locator('#report-period').getByText(/March 2031/).waitFor();
  await page.getByText('This period is not over yet').waitFor();
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await page.locator('#report-period').getByText(/Mar 24/).waitFor();
  await page.getByRole('button', { name: 'Previous period' }).click();
  await page.locator('#report-period').getByText(/Mar 17/).waitFor();
  await page.locator('#report-changed').waitFor();
  await page.getByText('First saved version').waitFor();
  for (const [chip, title] of [['Quarter', 'Quarterly report'], ['6 months', 'Six months report'], ['Year', 'Annual report'], ['All', 'All time report'], ['Month', 'Monthly report']]) {
    await page.getByRole('button', { name: chip, exact: true }).click();
    await page.getByRole('heading', { name: title }).waitFor();
    await noOverflow();
  }
  await shot('goals-report-month');
  await page.getByRole('button', { name: 'Custom', exact: true }).click();
  await page.getByLabel('From').fill('2031-03-01');
  await page.getByLabel('To', { exact: true }).fill('2031-03-10');
  await page.getByRole('button', { name: 'Show these dates' }).click();
  await section('Training').getByText('Workouts done').waitFor();

  // Several goals at once; the main one stays first.
  await tab('Progress');
  await page.locator('#goals-row').click();
  const goal = page.locator('#goals-card');
  await goal.getByText(/is more realistic/).waitFor();
  await goal.getByText(/At this pace you reach it around/).waitFor();
  await page.getByRole('button', { name: 'Add a goal' }).click();
  const sheet = page.locator('#sheet');
  await sheet.getByLabel('Goal', { exact: true }).selectOption('lift');
  await sheet.getByLabel('Exercise', { exact: true }).selectOption('flat-press');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await sheet.getByText('Enter a target from 1 to 1000 lb.').waitFor();
  await sheet.getByLabel('Target (lb)').fill('45');
  await sheet.getByRole('button', { name: 'Save' }).click();
  const lift = page.locator('.goals-item').filter({ hasText: 'Exercise weight' });
  await lift.getByText(/Now 30/).waitFor();
  await page.getByRole('button', { name: 'Add a goal' }).click();
  await sheet.getByLabel('Goal', { exact: true }).selectOption('steps');
  await sheet.getByLabel('Target (steps a day)').fill('8000');
  await sheet.getByRole('button', { name: 'Save' }).click();
  const steps = page.locator('.goals-item').filter({ hasText: 'Daily steps' });
  await steps.getByText('Not enough data yet', { exact: true }).waitFor();
  assert.equal(await steps.getByText(/Now –|Last 7 days –/).count(), 1);
  await lift.locator('summary').click();
  await lift.getByRole('button', { name: 'Change target' }).click();
  await sheet.getByLabel('Target (lb)').fill('50');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await lift.getByText(/Target 50 lb/).waitFor();
  const item = (await rows('goalItems')).find((g) => g.kind === 'lift');
  assert.deepEqual([item.start, item.target, item.history.map((h) => h.target)], [30, 50, [45, 50]]);
  await noOverflow();
  await shot('goals-list');
  await steps.locator('summary').click();
  await steps.getByRole('button', { name: 'Archive' }).click();
  await page.getByText('Archived goals (1)').click();
  await page.getByRole('button', { name: 'Restore' }).click();
  await steps.waitFor();

  // Removing the main goal needs a second tap and hides the countdown.
  await goal.locator('summary').click();
  await shot('goals-edit', goal);
  await goal.getByRole('button', { name: 'Remove goal' }).click();
  await goal.getByRole('button', { name: 'Tap again to remove' }).click();
  await page.getByRole('heading', { name: 'Set a goal' }).waitFor();
  await tab('Today');
  assert.equal(await page.locator('#goals-countdown').count(), 0);

  // The next month: March is saved and offered.
  await page.clock.setFixedTime(new Date('2031-04-02T09:00:00'));
  await page.reload();
  await tab('Today');
  await page.getByRole('button', { name: 'Notifications' }).click();
  await page.locator('#sheet').getByRole('button', { name: /Your monthly report is ready/ }).click();
  await page.locator('#report-period').getByText(/March 2031/).waitFor();
  await section('Training').locator('.r').filter({ hasText: 'Workouts done' }).getByText('8', { exact: true }).waitFor();
  assert.ok((await rows('reports')).some((r) => r.id === 'report-month-2031-03-01' && r.seen));
  await section('Training').getByText('Good weeks in a row').waitFor();
  await section('Training').getByText('XP earned').waitFor();
  assert.equal(await page.locator('#report-charts svg').count(), 2);
  assert.equal(await page.locator('#report-photos img').count(), 2);
  await noOverflow();
  assert.deepEqual(errors, []);
  console.log('goals e2e ok');
} finally {
  await close();
}
