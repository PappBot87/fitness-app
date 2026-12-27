import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/generator.js';
import { dailyTarget, maintenanceSuggestion, restingBurn, targetWeight, fatTarget, carbTarget, fibreTarget } from '../src/nutrition.js';
import { mealForHour, foodValues, perServingText, dayTotals, weekPattern } from '../src/food-math.js';
import { readProduct } from '../src/food-lookup.js';
import { portionDiff, usualFor, rememberPortion, forgetPortion } from '../src/portions.js';
import { RECIPES, INGREDIENTS, recipeById, perServing, filterRecipes, parseDislikes, planWeek, storagePlan, prepSteps, groceryList, amountText, groceryText } from '../src/recipes.js';

// Made-up values.
const TODAY = '2030-03-01';
const settings = { sex: 'male', birthYear: 2000, heightIn: 70, activity: 'moderate', pace: 'keep' };
const body = [{ date: '2030-02-28', weight: 200 }];
const target = (n = {}, rows = body) => dailyTarget({ ...settings, ...n }, rows, TODAY);

test('targets follow Mifflin-St Jeor and protein per kg', () => {
  const bmr = 10 * (200 / 2.20462) + 6.25 * 177.8 - 5 * 30 + 5;
  assert.ok(Math.abs(restingBurn({ sex: 'male', age: 30, heightIn: 70, weightLb: 200 }) - bmr) < 1e-9);
  const t = target();
  assert.deepEqual(t.missing, []);
  assert.equal(t.kcal, Math.ceil((bmr * 1.55) / 10) * 10);
  assert.equal(t.protein, 145);
  assert.ok(target({ sex: 'female' }).kcal < t.kcal);
});

test('nothing is made up when something is missing', () => {
  assert.deepEqual(dailyTarget(undefined, [], TODAY), { kcal: null, protein: null, missing: ['sex', 'birth year', 'height', 'activity level', 'a weigh-in'] });
  assert.deepEqual(target({}, [{ date: TODAY, weight: null }]).missing, ['a weigh-in']);
});

test('safety limits', () => {
  const keep = target().maintenance;
  const slow = target({ pace: 'slow' });
  assert.ok(Math.abs(keep - slow.kcal - 500) < 15); // 0.5% of 200 lb a week
  for (const n of [{ pace: 'steady' }, { kcalOverride: 500 }, { activity: 'low', pace: 'steady' }, { sex: 'female', activity: 'low', kcalOverride: 1 }]) {
    for (const weight of [100, 200, 400]) {
      const t = target(n, [{ date: TODAY, weight }]);
      assert.ok(t.kcal >= t.bmr - 1, 'resting burn');
      assert.ok(t.maintenance - t.kcal <= Math.min(750, t.maintenance * 0.25) + 1, 'deficit');
    }
  }
  assert.equal(target({ kcalOverride: 500 }).limited, true);
  assert.equal(target({}, [{ date: TODAY, weight: 400 }]).protein, 200);
  assert.equal(target({ proteinOverride: 220 }).protein, 220);
  assert.equal(target({ kcalOverride: 3200 }).kcal, 3200);
  assert.equal(target({ birthYear: 2015, pace: 'steady' }).kcal, target({ birthYear: 2015 }).kcal);
});

test('fat, carbs and fibre are estimated from the calorie target', () => {
  assert.equal(fatTarget(2400, 180), 80); // 30% of calories
  assert.equal(fatTarget(1500, 250), 68); // the 0.6 g per kg floor wins
  assert.equal(carbTarget(2400, 160, 80), 260);
  assert.equal(carbTarget(1200, 300, 80), 0);
  assert.equal(fibreTarget(2400), 34);
  const t = target();
  assert.deepEqual([t.fat, t.carbs, t.fibre], [fatTarget(t.kcal, 200), carbTarget(t.kcal, t.protein, t.fat), fibreTarget(t.kcal)]);
});

test('one weigh-in cannot swing the target', () => {
  const week = [200, 200, 200].map((weight, i) => ({ date: addDays(TODAY, -3 + i), weight }));
  const spike = [...week, { date: TODAY, weight: 212 }];
  assert.deepEqual(targetWeight(spike, TODAY), { weightLb: 203, averaged: true });
  assert.equal(target({}, spike).kcal, target({}, [{ date: TODAY, weight: 203 }]).kcal);
  assert.equal(target({}, spike).protein, target({}, [{ date: TODAY, weight: 203 }]).protein);
  // Fewer than 3 in the last 7 days: the latest one is used. Older and future ones do not count.
  const two = [{ date: addDays(TODAY, -7), weight: 190 }, { date: addDays(TODAY, -2), weight: 200 }, { date: TODAY, weight: 204 }, { date: addDays(TODAY, 1), weight: 150 }];
  assert.deepEqual(targetWeight(two, TODAY), { weightLb: 204, averaged: false });
});

test('servings scale the food and unknown macros stay unknown', () => {
  assert.deepEqual(foodValues({ kcal: '200', protein: '10.5', carbs: '', fat: '0' }, '1.5'), { kcal: 300, protein: 15.8, carbs: null, fat: 0, fibre: null });
  assert.equal(foodValues({ kcal: '' }), null);
  assert.equal(foodValues({ kcal: '6000' }, 2), null);
  assert.equal(foodValues({ kcal: '100', protein: '-1' }), null);
  assert.equal(foodValues({ kcal: '100' }, 0), null);
  assert.deepEqual(perServingText({ kcal: 300, protein: 15, carbs: null, servings: 1.5 }), { kcal: '200', protein: '10', carbs: '', fat: '', fibre: '' });
  const sum = dayTotals([{ kcal: 100, protein: 10, carbs: 5 }, { kcal: 50, protein: null }]);
  assert.deepEqual([sum.kcal, sum.protein, sum.carbs, sum.fat, sum.unknown.protein, sum.unknown.carbs, sum.unknown.fat], [150, 10, 5, null, 1, 1, 2]);
  assert.deepEqual([7, 12, 19, 16, 23].map(mealForHour), ['breakfast', 'lunch', 'dinner', 'snack', 'snack']);
});

test('the weekly pattern needs 4 logged days', () => {
  const row = (back, kcal, protein, meal) => ({ date: addDays(TODAY, -back), kcal, protein, meal });
  const three = [row(1, 900, 100, 'lunch'), row(2, 900, 100, 'lunch'), row(3, 900, 100, 'lunch'), row(0, 900, 100), row(8, 900, 100)];
  assert.deepEqual(weekPattern(three, TODAY, 90), { logged: 3 });
  const four = [...three, row(4, 300, null, 'dinner'), row(1, 1300, 50, 'dinner')];
  assert.deepEqual(weekPattern(four, TODAY, 120), { logged: 4, full: 3, kcal: 1333, proteinDays: 1, topMeal: 'Lunch' });
  assert.equal(weekPattern(four, TODAY).proteinDays, null);
});

test('portions and barcodes', () => {
  assert.equal(portionDiff(200, 2, 1.5), -100);
  assert.equal(portionDiff(NaN, 2, 1), null);
  const memory = rememberPortion({}, ' Test Oats ', 1.5);
  assert.equal(usualFor(memory, 'test oats'), 1.5);
  assert.equal(usualFor(memory, 'constructor'), null);
  assert.deepEqual(forgetPortion(memory, 'TEST OATS'), {});
});

test('a looked-up product is read per serving or per 100 g, and unknown values stay unknown', () => {
  const product = (o) => ({ status: 1, product: { product_name: 'Test bar', brands: 'Acme,Other', ...o } });
  assert.equal(readProduct({ status: 0 }), null);
  assert.equal(readProduct(product({ nutriments: { proteins_100g: 5 } })), null);
  assert.deepEqual(readProduct(product({ nutriments: { 'energy-kcal_100g': 400, proteins_100g: '10', fat_100g: '' } })), { name: 'Test bar (Acme)', portion: '100 g', kcal: 400, protein: 10, carbs: null, fat: null, fibre: null });
  const served = readProduct(product({ serving_size: '1 bar (40 g)', serving_quantity: '40', nutriments: { 'energy-kcal_100g': 400, proteins_100g: 10 } }));
  assert.deepEqual([served.portion, served.kcal, served.protein, served.fat], ['1 bar (40 g)', 160, 4, null]);
  assert.equal(readProduct(product({ nutriments: { 'energy-kcal_100g': -5 } })), null);
});

const days = (n, fn) => Array.from({ length: n }, (_, i) => fn(addDays(TODAY, -n + i), i));
const flat = days(20, (date) => ({ date, weight: 200 }));
const meals = (kcal, n = 16) => days(n, (date) => ({ date, kcal, protein: 100 }));

test('suggestion needs two weeks of data and moves at most 150', () => {
  const eat = (food, n = {}, rows = flat) => maintenanceSuggestion({ ...settings, ...n }, rows, food, TODAY);
  const down = eat(meals(2000));
  assert.equal(down.change, -150);
  assert.ok(down.reason.includes('2000') && down.kcal < target({}, flat).kcal);
  assert.equal(eat(meals(3800)).change, 150);
  assert.equal(eat(meals(target({}, flat).maintenance)), null); // already right
  assert.equal(eat(meals(2000, 12)), null); // less than 2 weeks
  assert.equal(eat(meals(2000).filter((_, i) => i % 2 === 0)), null); // too few days
  assert.equal(eat(meals(300)), null); // half-logged days do not count
  assert.equal(eat(meals(2000), {}, flat.slice(-3)), null); // no weight rate
  assert.equal(eat(meals(2000), { reviewedOn: addDays(TODAY, -3) }), null);
  assert.ok(eat(meals(2000), { reviewedOn: addDays(TODAY, -7) }));
  assert.equal(eat(meals(2000), { kcalOverride: 2500 }), null);
  const adjusted = target({ adjust: -150 }, flat);
  assert.equal(adjusted.maintenance, target({}, flat).maintenance - 150);
});

test('recipes are complete and their totals match the macros', () => {
  assert.equal(RECIPES.length, 12);
  for (const r of RECIPES) {
    const p = perServing(r);
    const macros = 4 * p.protein + 4 * p.carbs + 9 * p.fat;
    assert.ok(Math.abs(macros - p.kcal) / p.kcal < 0.12, `${r.id}: ${p.kcal} vs ${macros}`);
    assert.ok(p.protein >= 25, r.id);
    assert.ok(r.minutes > 0 && r.tags.length && r.steps.length >= 3, r.id);
    assert.ok(r.ingredients.every((i) => i.amount > 0 && i.unit && i.aisle), r.id);
    const text = r.steps.join(' ');
    const has = (word) => r.ingredients.some((i) => i.name.includes(word));
    if (has('chicken breast') || has('chicken thighs')) assert.match(text, /165 F/);
    if (has('ground beef')) assert.match(text, /160 F/);
    if (has('ground turkey')) assert.match(text, /165 F/);
  }
  // One total worked by hand: 8 eggs, 1.5 cups whites, 3 spinach, 1 pepper, 0.5 cheese over 4.
  assert.equal(perServing(recipeById['egg-cups']).kcal, Math.round((8 * 72 + 1.5 * 126 + 3 * 7 + 31 + 0.5 * 455) / 4));
  for (const [name, row] of Object.entries(INGREDIENTS)) assert.equal(row.length, 6, name);
});

test('filters and the prep plan', () => {
  assert.deepEqual(parseDislikes(' Eggs, ,onions,eggs '), ['eggs', 'onions']);
  const left = filterRecipes({ maxMinutes: 30, dislikes: ['eggs', 'onions'] });
  assert.ok(left.length && left.every((r) => r.minutes <= 30 && !r.ingredients.some((i) => /egg|onion/.test(i.name))));
  const picks = planWeek({ lunches: 5, dinners: 6, people: 2, target: { kcal: 2400, protein: 150 } });
  const sum = (slot, key) => picks.filter((p) => p.slot === slot).reduce((a, p) => a + p[key], 0);
  assert.equal(sum('lunch', 'meals'), 5);
  assert.equal(sum('dinner', 'portions'), 12);
  assert.equal(new Set(picks.map((p) => p.id)).size, picks.length);
  assert.ok(picks.length >= 4);
  assert.notDeepEqual(planWeek({ lunches: 5, dinners: 6, shuffle: 1 }), planWeek({ lunches: 5, dinners: 6 }));
  assert.deepEqual(planWeek({ lunches: 0, dinners: 0 }), []);
  for (const row of storagePlan(picks, 2)) {
    assert.equal(row.fridge + row.freeze + row.fresh, row.portions);
    if (!recipeById[row.id].freezes) assert.equal(row.freeze, 0);
  }
  for (const slot of ['lunch', 'dinner']) assert.ok(storagePlan(picks, 2).filter((r) => r.slot === slot).reduce((a, r) => a + r.fridge, 0) <= 6);
  assert.equal(prepSteps(picks).length, picks.length + 4);
});

test('grocery list combines, scales and groups', () => {
  const list = groceryList([{ id: 'chicken-bowls', portions: 8 }, { id: 'lentil-soup', portions: 3 }]);
  const item = (name) => list.find((i) => i.name === name);
  assert.equal(item('chicken breast').amount, 24 * 2 + 24 / 2);
  assert.equal(list.filter((i) => i.name === 'chicken breast').length, 1);
  assert.equal(item('diced tomatoes, 14.5 oz').amount, 1); // whole cans
  assert.equal(item('olive oil').amount, 2.5);
  const aisles = list.map((i) => i.aisle);
  assert.deepEqual(aisles, [...aisles].sort());
  assert.equal(amountText(item('olive oil')), '2 1/2 tbsp');
  assert.equal(amountText(item('chicken breast')), '60 oz (3.8 lb)');
  assert.match(groceryText(list), /Meat and fish\n\[ \] chicken breast: 60 oz/);
});
