import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/generator.js';
import { dailyTarget, maintenanceSuggestion, restingBurn } from '../src/nutrition.js';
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
