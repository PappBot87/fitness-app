// Food page and supplements in a phone-sized browser. All values are made up.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { todayIso, addDays } from '../src/generator.js';
import { start, seed } from './harness.js';

const { url, context, close } = await start();
const shots = process.env.SHOTS;
const errors = [];
const page = await context.newPage();
page.setDefaultTimeout(8000);
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = async (name, full = true) => shots && page.screenshot({ path: join(shots, `${name}.png`), fullPage: full });
const tab = (name) => page.locator('#nav').getByRole('button', { name }).click();
const button = (name, exact = true) => page.getByRole('button', { name, exact });
const addFood = async (name, kcal, protein) => {
  await page.locator('#meals-name').fill(name);
  await page.locator('#meals-kcal').fill(kcal);
  await page.locator('#meals-protein').fill(protein);
  await button('Add food').click();
  await page.locator('[data-food]').filter({ hasText: name }).waitFor();
};
const entry = (name) => page.locator('[data-food]').filter({ hasText: name });
const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

try {
  await page.goto(url);
  await button('Create my plan').click();
  await button('Start workout').waitFor();

  await tab('Food');
  await page.getByText('To set targets, add:').waitFor();
  assert.ok(await page.getByText('a weigh-in', { exact: false }).count());
  await shot('food-empty');

  // Targets
  await page.locator('[name=sex]').selectOption('female');
  await page.locator('[name=birthYear]').fill('1990');
  await page.locator('[name=feet]').fill('5');
  await page.locator('[name=inches]').fill('6');
  await page.locator('[name=activity]').selectOption('moderate');
  await page.locator('[name=pace]').selectOption('slow');
  await button('Save targets').click();
  await page.getByText('To set targets, add: a weigh-in.').waitFor();
  await seed(page, { body: [{ id: todayIso(), date: todayIso(), weight: 180, waist: null }] });
  await page.reload();
  await tab('Food');
  await page.getByText(/calories and .* g protein a day/).waitFor();
  await shot('food-targets');

  // Log, edit, delete
  await button('Add food').click();
  await page.getByText('Type a name first.').waitFor();
  await page.locator('#meals-name').fill('Test <b>sandwich</b>');
  // Typed text must survive the photo redraw.
  await page.locator('#meals-photo').setInputFiles('assets/icons/icon-192.png');
  await page.locator('#meals-form img').waitFor();
  assert.equal(await page.locator('#meals-name').inputValue(), 'Test <b>sandwich</b>');
  await page.locator('#meals-kcal').fill('450');
  await page.locator('#meals-protein').fill('30');
  await button('Add food').click();
  await entry('Test <b>sandwich</b>').locator('img').waitFor();
  assert.ok((await entry('sandwich').locator('img').getAttribute('src')).startsWith('data:image/jpeg'));
  await addFood('Made-up snack', '200', '10');
  await entry('snack').getByRole('button', { name: 'Edit' }).click();
  await page.locator('#meals-kcal').fill('250');
  await button('Save change').click();
  await entry('snack').getByText('250 calories').waitFor();
  assert.equal(await page.locator('[data-food]').count(), 2);
  await entry('snack').getByRole('button', { name: 'Delete' }).click();
  await entry('snack').getByRole('button', { name: 'Tap again' }).click();
  await entry('snack').waitFor({ state: 'detached' });

  // Favourites and other days
  await entry('sandwich').getByRole('button', { name: '☆ Favorite' }).click();
  await button('Previous day').click();
  await page.getByText('Nothing logged for this day.').waitFor();
  await page.getByRole('button', { name: /sandwich.*450 cal/ }).click();
  await entry('sandwich').waitFor();
  await button('Next day').click();
  assert.equal(await page.locator('[data-food]').count(), 1);
  assert.ok(await button('Next day').isDisabled());
  assert.ok(await noSideScroll());
  await shot('food-log');

  // Recipes and filters
  await page.getByText(/^Recipes \(12 of 12\)/).click();
  await page.locator('#meals-dislikes').fill('shrimp, onions');
  await page.locator('#meals-time').selectOption('30');
  await button('Apply filters').click();
  await page.getByText(/^Recipes \(\d of 12\)/).waitFor();
  assert.equal(await page.getByText('Shrimp fried rice').count(), 0);
  await page.getByText('Tuna salad wraps').click();
  await page.locator('[data-do="meals.eat:tuna-wraps"]').click();
  await page.getByText('Added to today.').waitFor();
  await entry('Tuna salad wraps').waitFor();
  await page.getByText('Tuna salad wraps').last().scrollIntoViewIfNeeded();
  await shot('food-recipe');
  await page.locator('#meals-time').selectOption('0');
  await button('Apply filters').click();
  await page.getByText(/^Recipes \(\d+ of 12\)/).click();

  // Meal prep and groceries
  await page.getByText('Meal prep plan', { exact: true }).click();
  await button('Make plan').click();
  await page.getByText('Prep day order').waitFor();
  await page.getByText('3 to 4 days', { exact: false }).waitFor();
  await button('Try other recipes').click();
  await page.getByText('Prep day order').waitFor();
  await page.getByText(/^Grocery list \(\d+\)/).click();
  const ticks = page.locator('[data-change^="meals.grocery"]');
  assert.ok((await ticks.count()) > 5);
  await ticks.first().check();
  await ticks.nth(2).check();
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await button('Copy list').click();
  await page.getByText('List copied.').waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /\[x\]/);
  assert.ok(await noSideScroll());
  await shot('food-plan');
  await page.reload();
  await tab('Food');
  await page.getByText(/^Grocery list \(\d+\)/).click();
  assert.equal(await ticks.first().isChecked(), true);
  assert.equal(await ticks.nth(1).isChecked(), false);
  assert.equal(await ticks.nth(2).isChecked(), true);

  // Today: food card and supplements. Another module's fields in `daily` must stay.
  await seed(page, { daily: [{ id: todayIso(), date: todayIso(), creatine: false, shake: false, sleep: 4, feel: 3, sore: true }], kv: [{ key: 'favourites', value: [] }] });
  await page.reload();
  await page.getByRole('heading', { name: 'Food today' }).waitFor();
  await page.getByLabel('Creatine').check();
  await page.getByLabel('Protein shake').check();
  await page.getByText('To count the shake').waitFor();
  const stored = (store) => page.evaluate((s) => new Promise((res) => {
    indexedDB.open('fitness').onsuccess = (e) => { e.target.result.transaction(s).objectStore(s).getAll().onsuccess = (x) => res(x.target.result); };
  }), store);
  assert.equal((await stored('food')).filter((f) => /shake/i.test(f.name)).length, 0);
  assert.deepEqual((await stored('daily'))[0], { id: todayIso(), date: todayIso(), creatine: true, shake: true, sleep: 4, feel: 3, sore: true });
  await page.getByRole('heading', { name: 'Supplements' }).scrollIntoViewIfNeeded();
  await shot('today-supplements', false);
  await page.locator('#meals-shake-kcal').fill('160');
  await page.locator('#meals-shake-protein').fill('30');
  await button('Add shake to food log').click();
  await page.getByText('Your shake is in the food log.').waitFor();
  assert.equal((await stored('food')).filter((f) => f.name === 'Protein shake' && f.kcal === 160).length, 1);
  await shot('today', true);
  await button('Open food log').click();
  await entry('Protein shake').waitFor();

  // A saved suggestion only changes the target when accepted.
  const history = Array.from({ length: 20 }, (_, i) => addDays(todayIso(), -20 + i));
  await seed(page, {
    body: history.map((d) => ({ id: d, date: d, weight: 180, waist: null })),
    food: history.map((d) => ({ id: `h-${d}`, date: d, at: 1, name: 'Made-up meal', kcal: 1600, protein: 90, photo: null })),
  });
  await page.reload();
  await tab('Food');
  await page.getByRole('heading', { name: 'Change your calorie target?' }).waitFor();
  const goal = await page.getByText(/calories and .* g protein a day/).textContent();
  await page.getByRole('heading', { name: 'Change your calorie target?' }).scrollIntoViewIfNeeded();
  await shot('food-suggestion', false);
  await button('Accept').click();
  await page.getByRole('heading', { name: 'Change your calorie target?' }).waitFor({ state: 'detached' });
  assert.notEqual(await page.getByText(/calories and .* g protein a day/).textContent(), goal);

  assert.deepEqual(errors, []);
  console.log('Meals e2e passed.');
} catch (err) {
  await shot('failure');
  console.log(errors);
  throw err;
} finally {
  await close();
}
