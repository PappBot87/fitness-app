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
const sheet = page.locator('dialog[open]');
const entry = (name) => page.locator('[data-food]').filter({ hasText: name });
const save = async () => { await button('Save food').click(); await sheet.waitFor({ state: 'detached' }).catch(() => {}); await page.locator('#meals-sheet').waitFor({ state: 'detached' }); };
const addFood = async (name, kcal, protein) => {
  await button('Add food').click();
  await page.locator('#meals-name').fill(name);
  await page.locator('#meals-kcal').fill(kcal);
  await page.locator('#meals-protein').fill(protein);
  await save();
  await entry(name).waitFor();
};
const stored = (store) => page.evaluate((s) => new Promise((res) => {
  indexedDB.open('fitness').onsuccess = (e) => { e.target.result.transaction(s).objectStore(s).getAll().onsuccess = (x) => res(x.target.result); };
}), store);
const macro = (k) => page.locator(`[data-macro=${k}]`);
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
  assert.equal(await page.getByRole('heading', { name: 'Food photo estimates' }).count(), 0);
  await button('Add food').click();
  await button('Save food').click();
  await page.getByText('Type a name first.').waitFor();
  await page.locator('#meals-name').fill('Test <b>sandwich</b>');
  // Typed text must survive the photo redraw.
  await page.locator('#meals-photo').setInputFiles('assets/icons/icon-192.png');
  await page.locator('#meals-sheet img').waitFor();
  assert.equal(await page.locator('#meals-name').inputValue(), 'Test <b>sandwich</b>');
  assert.equal(await button('Estimate calories').count(), 0);
  await page.locator('#meals-kcal').fill('450');
  await page.locator('#meals-protein').fill('30');
  await page.getByText(/This food: 450 kcal\. After it: [\d,]+ kcal left/).waitFor();
  await shot('food-sheet', false);
  await save();
  await entry('Test <b>sandwich</b>').locator('img').waitFor();
  assert.ok((await entry('sandwich').locator('img').getAttribute('src')).startsWith('data:image/jpeg'));
  await addFood('Made-up snack', '200', '10');
  await macro('carbs').getByText(/^– \/ \d+ g$/).waitFor();
  await page.getByText('2 foods have no carbs typed in', { exact: false }).waitFor();
  await entry('Made-up snack').click();
  await page.locator('#meals-kcal').fill('250');
  await page.locator('#meals-carbs').fill('20');
  await button('Save change').click();
  await entry('Made-up snack').getByText('250 kcal').waitFor();
  await macro('carbs').getByText(/^20\+ \/ \d+ g$/).waitFor();
  await macro('protein').getByText(/^40 \/ \d+ g$/).waitFor();
  assert.equal(await page.locator('[data-food]').count(), 2);
  await entry('Made-up snack').click();
  await button('Delete').click();
  await button('Tap again').click();
  await entry('Made-up snack').waitFor({ state: 'detached' });

  // Favourites and other days
  await entry('sandwich').click();
  await sheet.getByRole('button', { name: 'Favorite', exact: true }).click();
  await sheet.locator('[data-do="meals.fav"][aria-pressed="true"]').waitFor();
  await button('Close').click();
  await page.getByLabel('Day', { exact: true }).selectOption({ label: 'Yesterday' });
  await page.getByText('Nothing logged for this day.').waitFor();
  await page.getByRole('button', { name: /sandwich.*450 kcal/ }).click();
  await entry('sandwich').waitFor();
  await page.getByLabel('Day', { exact: true }).selectOption({ label: 'Today' });
  assert.equal(await page.locator('[data-food]').count(), 1);
  // A date field reaches older days, never future ones.
  await page.getByLabel('Day', { exact: true }).selectOption('pick');
  assert.equal(await page.getByLabel('Date', { exact: true }).getAttribute('max'), todayIso());
  await page.getByLabel('Date', { exact: true }).fill(addDays(todayIso(), -30));
  await page.getByText('Nothing logged for this day.').waitFor();
  await page.getByLabel('Day', { exact: true }).selectOption({ label: 'Today' });

  // Repeat yesterday, water with undo
  const before = await page.locator('[data-food]').count();
  await page.locator('[data-do^="meals.repeat:"]').click();
  await page.getByText('Added 1 food.').waitFor();
  assert.equal(await page.locator('[data-food]').count(), before + 1);
  await button('Add 250 ml').click();
  await button('Add 250 ml').click();
  await page.getByText('2 glasses · 500 ml').waitFor();
  await button('Undo').click();
  await page.getByText('1 glass · 250 ml').waitFor();
  assert.equal((await stored('daily')).find((d) => d.id === todayIso()).waterMl, 250);
  await page.getByText('Not enough data yet. 1 of 4 logged days.').waitFor();

  // Portion help: nothing is remembered until you accept it.
  await button('Add food').click();
  await page.locator('#meals-name').fill('Test oats');
  await page.locator('#meals-kcal').fill('200');
  await page.getByText('Portion help').click();
  await page.locator('[data-draft=usual]').fill('2');
  await page.getByText('The planned portion is about 200 kcal less.').waitFor();
  assert.equal((await stored('kv')).some((r) => r.key === 'portionMemory'), false);
  await button('Remember my usual').click();
  await page.getByText('Your usual here is 2 servings.').waitFor();
  await button('Use 2').click();
  await page.getByText('This food: 400 kcal.', { exact: false }).waitFor();
  await button('Start over').click();
  await button('Close').click();

  // Snap a meal opens the sheet and the camera within the tap. Other screens use food.snap.
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('Snap a meal').click()]);
  assert.equal(await chooser.element().getAttribute('capture'), 'environment');
  await button('Close').click();
  await tab('Today');
  const [again] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-do="food.snap"]').click()]);
  assert.equal(await again.element().getAttribute('id'), 'meals-camera');
  await page.locator('#meals-sheet').waitFor();
  await button('Close').click();
  await tab('Today');
  await page.locator('[data-do="food.water:250"]').click();
  await page.getByText('Added 250 ml of water. 500 ml today.').waitFor();
  await tab('Food');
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

  // Barcodes, with a stand-in reader. Only foods you saved yourself are found.
  assert.equal(await button('Scan barcode').count(), await page.evaluate(() => ('BarcodeDetector' in window ? 1 : 0)));
  await page.addInitScript(() => { window.BarcodeDetector = class { async detect() { return [{ rawValue: '0000000000017' }]; } }; });
  await page.reload();
  await tab('Food');
  const scan = async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-do="meals.scan"]').click()]);
    await chooser.setFiles('assets/icons/icon-192.png');
  };
  await scan();
  await page.getByText('New barcode.').waitFor();
  await page.locator('#meals-name').fill('Test bar');
  await page.locator('#meals-kcal').fill('210');
  await save();
  assert.deepEqual((await stored('kv')).find((r) => r.key === 'barcodes').value['0000000000017'], { name: 'Test bar', kcal: 210, protein: null, carbs: null, fat: null, fibre: null });
  await scan();
  await page.getByText('Found in your saved foods.').waitFor();
  assert.equal(await page.locator('#meals-kcal').inputValue(), '210');
  await button('Close').click();

  // The free database, answered by a stand-in. Nothing is sent before the button is tapped, and then only the number.
  const asked = [];
  let answer = { status: 200, json: { status: 1, product: { product_name: 'Sample yogurt <b>', brands: 'Acme', nutriments: { 'energy-kcal_100g': 97, proteins_100g: 9 } } } };
  await page.context().route('https://world.openfoodfacts.org/**', (r) => { asked.push(r.request()); return r.fulfill({ ...answer, headers: { 'access-control-allow-origin': '*' } }); });
  await page.evaluate(() => { window.BarcodeDetector = class { async detect() { return [{ rawValue: '0000000000024' }]; } }; });
  await scan();
  await button('Look it up online').waitFor();
  assert.equal(asked.length, 0);
  await button('Look it up online').click();
  await page.getByText('1 serving here is 100 g').waitFor();
  assert.match(asked[0].url(), /\/product\/0000000000024\.json\?fields=/);
  assert.equal(asked[0].headers().referer, undefined);
  assert.deepEqual([await page.locator('#meals-name').inputValue(), await page.locator('#meals-kcal').inputValue(), await page.locator('#meals-fat').inputValue()], ['Sample yogurt <b> (Acme)', '97', '']);
  await button('Close').click();
  answer = { status: 503, body: '' };
  await scan();
  await button('Look it up online').click();
  await page.getByText('Could not reach the food database.').waitFor();
  await button('Close').click();
  errors.splice(0, errors.length, ...errors.filter((e) => !/503/.test(e)));

  assert.deepEqual(errors, []);
  console.log('Meals e2e passed.');
} catch (err) {
  await shot('failure');
  console.log(errors);
  throw err;
} finally {
  await close();
}
