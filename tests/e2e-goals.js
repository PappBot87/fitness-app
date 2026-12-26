// Goals, countdown, weekly check-in and monthly recap in a phone-sized browser. All data is made up.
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
  await page.locator('#goals-month').getByText('Not enough data yet').waitFor();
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
  await page.locator('#goals-countdown').scrollIntoViewIfNeeded();
  await shot('goals-today');
  await tab('Week');
  const week = page.locator('#goals-week-2031-03-24');
  await week.getByRole('button', { name: 'Save check-in' }).click();
  await week.getByText('Pick energy, hunger and stress first.').waitFor();
  await shot('goals-checkin-form', week);
  for (const [label, value] of [['Energy', '4'], ['Hunger', '3'], ['Stress', '2']]) await week.getByLabel(label).selectOption(value);
  await week.getByLabel('What got in the way?').fill('A busy made-up week <script>');
  await week.getByRole('button', { name: 'Save check-in' }).click();
  await week.getByText('2 of 4 planned').waitFor();
  await page.reload();
  await tab('Week');
  await week.getByText('In the way: A busy made-up week <script>').waitFor();
  assert.equal(await week.getByLabel('Energy').isVisible(), false);
  await noOverflow();
  await shot('goals-checkin', week);

  await tab('Progress');
  const month = page.locator('#goals-month');
  await month.getByText('Good weeks in a row').waitFor();
  assert.equal(await month.getByLabel('Month').inputValue(), '2031-03');
  assert.equal(await month.locator('svg').count(), 2);
  assert.equal(await month.locator('img').count(), 2);
  await noOverflow();
  await shot('goals-month', month);
  const goal = page.locator('#goals-card');
  await goal.getByText(/is more realistic/).waitFor();
  await goal.getByText(/At this pace you reach it around/).waitFor();
  await shot('goals-card', goal);
  await goal.locator('summary').click();
  await shot('goals-edit', goal);
  await goal.getByRole('button', { name: 'Remove goal' }).click();
  await goal.getByRole('button', { name: 'Tap again to remove' }).click();
  await page.getByRole('heading', { name: 'Set a goal' }).waitFor();
  await tab('Today');
  assert.equal(await page.locator('#goals-countdown').count(), 0);

  // The next month starts with one workout short of a recap.
  await page.clock.setFixedTime(new Date('2031-04-02T09:00:00'));
  await seed(page, { body: [{ id: '2031-04-01', date: '2031-04-01', weight: 194, waist: null }] });
  await page.reload();
  await tab('Progress');
  await month.getByText('Finish 2 workouts').waitFor();
  await month.getByLabel('Month').selectOption('2031-03');
  await month.getByText('XP earned').waitFor();
  assert.deepEqual(errors, []);
  console.log('goals e2e ok');
} finally {
  await close();
}
