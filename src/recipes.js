// Recipes, plus the meal prep and grocery maths. Pure data and functions.
// Values per ONE unit, ordinary food-table references: [unit, aisle, calories, protein, carbs, fat].
// Meat, fish, rice, pasta and lentils are measured raw or dry.
const MEAT = 'Meat and fish';
const DAIRY = 'Dairy and eggs';
const FRESH = 'Produce';
const DRY = 'Pantry';
const BREAD = 'Bakery';
const ICE = 'Frozen';

export const INGREDIENTS = {
  'chicken breast': ['oz', MEAT, 34, 6.4, 0, 0.7],
  'chicken thighs, boneless': ['oz', MEAT, 34, 5.6, 0, 1.2],
  'ground beef, 93% lean': ['oz', MEAT, 43, 5.9, 0, 2],
  'ground turkey, 93% lean': ['oz', MEAT, 43, 5.3, 0, 2.4],
  'salmon fillet': ['oz', MEAT, 52, 5.7, 0, 3.1],
  'shrimp, peeled': ['oz', ICE, 24, 5.7, 0.3, 0.3],
  'tuna, canned in water': ['oz', DRY, 33, 7.2, 0, 0.3],
  eggs: ['each', DAIRY, 72, 6.3, 0.4, 4.8],
  'egg whites': ['cup', DAIRY, 126, 26.5, 1.8, 0.4],
  'plain Greek yogurt, nonfat': ['cup', DAIRY, 133, 23, 8, 0.9],
  'milk, 2%': ['cup', DAIRY, 122, 8, 12, 4.8],
  'shredded cheddar': ['cup', DAIRY, 455, 27, 4, 37],
  'grated parmesan': ['tbsp', DAIRY, 21, 1.9, 0.2, 1.4],
  'white rice, dry': ['cup', DRY, 675, 13, 148, 1.2],
  'brown rice, dry': ['cup', DRY, 685, 14, 143, 5],
  'whole wheat pasta, dry': ['oz', DRY, 99, 4.2, 21, 0.4],
  'rolled oats': ['cup', DRY, 307, 11, 55, 5.3],
  'lentils, dry': ['cup', DRY, 677, 47, 121, 2],
  'black beans, canned': ['cup', DRY, 218, 14.5, 40, 0.7],
  'kidney beans, canned': ['cup', DRY, 215, 13.4, 39, 1],
  'diced tomatoes, 14.5 oz': ['can', DRY, 80, 3.5, 17, 0.5],
  'marinara sauce': ['cup', DRY, 120, 4, 18, 3.5],
  salsa: ['cup', DRY, 70, 3.5, 15, 0.4],
  'chicken broth': ['cup', DRY, 15, 2, 1, 0.5],
  'olive oil': ['tbsp', DRY, 119, 0, 0, 13.5],
  'soy sauce': ['tbsp', DRY, 10, 1.3, 1, 0],
  honey: ['tbsp', DRY, 64, 0.1, 17, 0],
  'peanut butter': ['tbsp', DRY, 95, 3.6, 3.5, 8],
  'chili powder': ['tsp', DRY, 8, 0.4, 1.4, 0.4],
  'Italian seasoning': ['tsp', DRY, 3, 0.1, 0.7, 0.1],
  'whole wheat tortillas, large': ['each', BREAD, 210, 7, 35, 5],
  potatoes: ['oz', FRESH, 22, 0.6, 5, 0],
  'sweet potatoes': ['oz', FRESH, 24, 0.5, 5.7, 0],
  broccoli: ['cup', FRESH, 31, 2.5, 6, 0.3],
  'bell peppers': ['each', FRESH, 31, 1, 7, 0.3],
  onions: ['each', FRESH, 44, 1.2, 10, 0.1],
  garlic: ['clove', FRESH, 4, 0.2, 1, 0],
  carrots: ['each', FRESH, 25, 0.6, 6, 0.1],
  celery: ['stalk', FRESH, 6, 0.3, 1.2, 0.1],
  spinach: ['cup', FRESH, 7, 0.9, 1.1, 0.1],
  lettuce: ['cup', FRESH, 8, 0.6, 1.5, 0.1],
  'green beans': ['cup', FRESH, 31, 1.8, 7, 0.2],
  bananas: ['each', FRESH, 105, 1.3, 27, 0.4],
  'frozen mixed vegetables': ['cup', ICE, 80, 3.5, 16, 0.5],
  'frozen berries': ['cup', ICE, 70, 1, 17, 0.5],
};

// `items` amounts are for the whole batch of `servings`.
const recipe = (id, name, minutes, servings, main, tags, freezes, items, steps) => ({
  id, name, minutes, servings, main, tags, freezes, steps,
  ingredients: items.map(([n, amount]) => ({ name: n, amount, unit: INGREDIENTS[n][0], aisle: INGREDIENTS[n][1] })),
});

export const RECIPES = [
  recipe('chicken-bowls', 'Chicken rice bowls', 35, 4, 'chicken', ['lunch', 'dinner'], true,
    [['chicken breast', 24], ['white rice, dry', 1.25], ['broccoli', 4], ['bell peppers', 2], ['olive oil', 1], ['soy sauce', 3], ['honey', 1], ['garlic', 2]],
    ['Cook the rice as the bag says.', 'Cut the chicken into bite-size pieces. Chop the peppers and broccoli.', 'Heat the oil in a large pan over medium-high. Cook the chicken until the thickest piece reads 165 F, about 8 minutes. Move it to a plate.', 'Cook the vegetables in the same pan for 5 minutes with a splash of water.', 'Stir in the soy sauce, honey, chopped garlic and chicken. Serve over the rice.']),
  recipe('turkey-taco', 'Turkey taco skillet', 25, 4, 'turkey', ['lunch', 'dinner'], true,
    [['ground turkey, 93% lean', 20], ['black beans, canned', 1.5], ['salsa', 1], ['onions', 1], ['bell peppers', 1], ['chili powder', 4], ['shredded cheddar', 0.5], ['white rice, dry', 0.75]],
    ['Cook the rice as the bag says.', 'Chop the onion and pepper. Rinse the beans.', 'Brown the turkey with the onion in a large pan until the meat reads 165 F.', 'Add the pepper, chili powder, beans and salsa. Simmer for 8 minutes.', 'Serve over rice and top with cheese.']),
  recipe('beef-broccoli', 'Beef and broccoli', 25, 4, 'beef', ['dinner', 'lunch'], true,
    [['ground beef, 93% lean', 20], ['broccoli', 5], ['white rice, dry', 1.25], ['soy sauce', 4], ['honey', 1], ['garlic', 3], ['onions', 1]],
    ['Cook the rice as the bag says.', 'Slice the onion and cut the broccoli small. Chop the garlic.', 'Brown the beef in a large pan until it reads 160 F. Drain any fat.', 'Add the onion, broccoli and 1/4 cup water. Cover and cook for 6 minutes.', 'Stir in the garlic, soy sauce and honey for 2 minutes. Serve over rice.']),
  recipe('salmon-potatoes', 'Salmon, potatoes and green beans', 35, 4, 'fish', ['dinner'], false,
    [['salmon fillet', 24], ['potatoes', 24], ['green beans', 4], ['olive oil', 1], ['Italian seasoning', 2], ['garlic', 2]],
    ['Heat the oven to 425 F.', 'Cut the potatoes into small chunks. Toss with half the oil and roast for 15 minutes.', 'Add the green beans and salmon to the pan. Brush with the rest of the oil and sprinkle with seasoning and chopped garlic.', 'Roast for 12 to 15 minutes, until the salmon reads 145 F and flakes with a fork.']),
  recipe('thigh-tray', 'Sheet pan chicken and sweet potato', 45, 4, 'chicken', ['dinner', 'lunch'], true,
    [['chicken thighs, boneless', 28], ['sweet potatoes', 24], ['broccoli', 4], ['olive oil', 1], ['chili powder', 2], ['garlic', 2]],
    ['Heat the oven to 425 F.', 'Cube the sweet potatoes. Toss with half the oil and roast for 15 minutes.', 'Rub the chicken with the rest of the oil, chili powder and chopped garlic.', 'Add the chicken and broccoli to the pan. Roast for 20 minutes, until the chicken reads 165 F.']),
  recipe('turkey-pasta', 'Turkey meat sauce pasta', 30, 4, 'turkey', ['dinner', 'lunch'], true,
    [['ground turkey, 93% lean', 20], ['whole wheat pasta, dry', 10], ['marinara sauce', 3], ['spinach', 4], ['onions', 1], ['Italian seasoning', 2], ['grated parmesan', 4]],
    ['Boil a large pot of water and cook the pasta as the box says.', 'Brown the turkey with the chopped onion until the meat reads 165 F.', 'Add the sauce and seasoning. Simmer for 10 minutes.', 'Stir in the spinach until it wilts, then toss with the drained pasta. Top with parmesan.']),
  recipe('beef-chili', 'Beef and bean chili', 50, 6, 'beef', ['dinner', 'lunch'], true,
    [['ground beef, 93% lean', 32], ['kidney beans, canned', 3], ['diced tomatoes, 14.5 oz', 2], ['onions', 2], ['bell peppers', 2], ['garlic', 3], ['chili powder', 8], ['chicken broth', 1]],
    ['Chop the onions, peppers and garlic. Rinse the beans.', 'Brown the beef in a big pot until it reads 160 F. Drain any fat.', 'Add the onions and peppers and cook for 5 minutes. Stir in the garlic and chili powder.', 'Add the tomatoes, beans and broth. Simmer with the lid off for 30 minutes, stirring now and then.']),
  recipe('tuna-wraps', 'Tuna salad wraps', 10, 4, 'fish', ['lunch'], false,
    [['tuna, canned in water', 20], ['plain Greek yogurt, nonfat', 0.75], ['celery', 3], ['lettuce', 4], ['whole wheat tortillas, large', 4]],
    ['Drain the tuna well.', 'Chop the celery small. Mix it with the tuna and yogurt. Add salt and pepper to taste.', 'Keep the filling in the fridge. Fill each tortilla with lettuce and tuna just before eating.']),
  recipe('shrimp-rice', 'Shrimp fried rice', 30, 4, 'fish', ['dinner', 'lunch'], true,
    [['shrimp, peeled', 24], ['brown rice, dry', 1], ['frozen mixed vegetables', 3], ['eggs', 3], ['olive oil', 1], ['soy sauce', 3], ['garlic', 2]],
    ['Cook the rice as the bag says. Cold rice from the day before works even better.', 'Heat the oil in a large pan. Cook the shrimp until pink and solid white inside (145 F), about 3 minutes. Move to a plate.', 'Scramble the eggs in the pan until no longer runny.', 'Add the vegetables, garlic and rice. Fry for 5 minutes.', 'Stir in the shrimp and soy sauce.']),
  recipe('egg-cups', 'Egg and veggie muffin cups', 30, 4, 'eggs', ['breakfast'], true,
    [['eggs', 8], ['egg whites', 1.5], ['spinach', 3], ['bell peppers', 1], ['shredded cheddar', 0.5]],
    ['Heat the oven to 350 F and grease a 12-cup muffin pan.', 'Chop the spinach and pepper and share them between the cups.', 'Whisk the eggs, egg whites, salt and pepper. Pour into the cups and top with cheese.', 'Bake about 20 minutes, until the centers are set and read 160 F. A serving is 3 cups.']),
  recipe('oats', 'Berry overnight oats', 10, 4, 'dairy', ['breakfast', 'snack'], false,
    [['rolled oats', 2], ['plain Greek yogurt, nonfat', 3], ['milk, 2%', 1.5], ['frozen berries', 2], ['peanut butter', 4], ['honey', 2]],
    ['Set out 4 jars or tubs with lids.', 'In each one mix 1/2 cup oats, 3/4 cup yogurt and 1/3 cup plus 2 teaspoons milk.', 'Top with berries, 1 tablespoon peanut butter and a little honey.', 'Chill at least 4 hours. Eat cold.']),
  recipe('lentil-soup', 'Chicken and lentil soup', 45, 6, 'chicken', ['lunch', 'dinner'], true,
    [['chicken breast', 24], ['lentils, dry', 1.5], ['carrots', 3], ['celery', 3], ['onions', 1], ['diced tomatoes, 14.5 oz', 1], ['chicken broth', 7], ['olive oil', 1], ['Italian seasoning', 3], ['spinach', 3]],
    ['Chop the carrots, celery and onion. Rinse the lentils.', 'Heat the oil in a big pot and cook the chopped vegetables for 5 minutes.', 'Add the broth, tomatoes, lentils, seasoning and whole chicken breasts. Bring to a boil, then cover and simmer for 25 minutes.', 'Take out the chicken and check it reads 165 F. Shred it and put it back.', 'Stir in the spinach and serve.']),
];

export const recipeById = Object.fromEntries(RECIPES.map((r) => [r.id, r]));

export function perServing(r) {
  const sum = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const i of r.ingredients) {
    const [, , kcal, protein, carbs, fat] = INGREDIENTS[i.name];
    sum.kcal += kcal * i.amount;
    sum.protein += protein * i.amount;
    sum.carbs += carbs * i.amount;
    sum.fat += fat * i.amount;
  }
  return Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, Math.round(v / r.servings)]));
}

export const parseDislikes = (text) => [...new Set(String(text || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))];

export function filterRecipes({ maxMinutes = 0, dislikes = [] } = {}) {
  const words = dislikes.map((d) => d.toLowerCase().replace(/(?<=..)(es|s)$/, '')).filter(Boolean);
  return RECIPES.filter((r) => (!maxMinutes || r.minutes <= maxMinutes)
    && !r.ingredients.some((i) => words.some((w) => i.name.toLowerCase().includes(w))));
}

// Picks a few recipes near a third of the day's targets, avoiding the same protein twice.
// Returns [{id, slot, meals, portions}]. `shuffle` moves on to other choices.
export function planWeek({ lunches = 0, dinners = 0, people = 1, target = null, maxMinutes = 0, dislikes = [], shuffle = 0 }) {
  const pool = filterRecipes({ maxMinutes, dislikes });
  const kcal = (target?.kcal || 2100) / 3;
  const protein = (target?.protein || 135) / 3;
  const score = (r) => {
    const p = perServing(r);
    return Math.abs(p.kcal - kcal) / kcal + Math.max(0, protein - p.protein) / protein;
  };
  const picks = [];
  const used = new Set();
  for (const [slot, count] of [['lunch', lunches], ['dinner', dinners]]) {
    if (!count) continue;
    const ranked = pool.filter((r) => r.tags.includes(slot)).sort((a, b) => score(a) - score(b));
    if (!ranked.length) continue;
    const start = (shuffle * 2) % ranked.length;
    const order = [...ranked.slice(start), ...ranked.slice(0, start)];
    // One recipe covers up to 3 meals in a row.
    const dishes = Math.min(order.length, Math.ceil(count / 3));
    const mains = () => picks.map((x) => recipeById[x.id].main);
    for (let i = 0; i < dishes; i++) {
      const free = order.filter((r) => !used.has(r.id));
      const r = free.find((x) => !mains().includes(x.main)) || free[0] || order[i];
      used.add(r.id);
      const meals = Math.floor(count / dishes) + (i < count % dishes ? 1 : 0);
      picks.push({ id: r.id, slot, meals, portions: meals * people });
    }
  }
  return picks;
}

// Fridge for the first 3 days (4 at most), freezer for the rest.
export function storagePlan(picks, people = 1) {
  const room = {};
  for (const slot of ['lunch', 'dinner']) room[slot] = 3 * people;
  // Dishes that do not freeze get the early days.
  const rows = picks.map((p) => ({ ...p, fridge: 0, freeze: 0, fresh: 0 }))
    .sort((a, b) => recipeById[a.id].freezes - recipeById[b.id].freezes);
  for (const row of rows) {
    row.fridge = Math.min(row.portions, room[row.slot]);
    room[row.slot] -= row.fridge;
    row[recipeById[row.id].freezes ? 'freeze' : 'fresh'] = row.portions - row.fridge;
  }
  return rows;
}

export function prepSteps(picks) {
  if (!picks.length) return [];
  const list = [...new Set(picks.map((p) => p.id))].map((id) => recipeById[id]).sort((a, b) => b.minutes - a.minutes);
  return [
    'Clear the counter, get out your containers and wash all the produce.',
    ...list.map((r, i) => `${i ? 'While that cooks, start' : 'Start with'} ${r.name} (${r.minutes} min). Follow its recipe.`),
    'Use a clean board and knife after raw meat or fish.',
    'Split the food into shallow containers. Label each with the dish and date.',
    'Get everything into the fridge or freezer within 2 hours of cooking.',
  ];
}

const WHOLE = ['each', 'can', 'clove', 'stalk'];

// Same ingredient combined across recipes, scaled to the portions, grouped by aisle.
export function groceryList(picks) {
  const totals = {};
  for (const { id, portions } of picks) {
    const r = recipeById[id];
    for (const i of r.ingredients) {
      totals[i.name] ||= { name: i.name, unit: i.unit, aisle: i.aisle, amount: 0 };
      totals[i.name].amount += (i.amount * portions) / r.servings;
    }
  }
  return Object.values(totals)
    .map((t) => ({ ...t, amount: WHOLE.includes(t.unit) ? Math.ceil(t.amount - 1e-9) : Math.ceil(t.amount * 4 - 1e-9) / 4 }))
    .sort((a, b) => a.aisle.localeCompare(b.aisle) || a.name.localeCompare(b.name));
}

export function amountText({ amount, unit }) {
  const whole = Math.floor(amount);
  const part = { 0.25: '1/4', 0.5: '1/2', 0.75: '3/4' }[amount - whole];
  const num = part ? `${whole ? `${whole} ` : ''}${part}` : String(Math.round(amount * 100) / 100);
  if (unit === 'each') return num;
  const word = amount > 1 && ['cup', 'can', 'clove', 'stalk'].includes(unit) ? `${unit}s` : unit;
  return `${num} ${word}${unit === 'oz' && amount >= 16 ? ` (${Math.round((amount / 16) * 10) / 10} lb)` : ''}`;
}

export const groceryText = (items) => [...new Set(items.map((i) => i.aisle))]
  .map((aisle) => `${aisle}\n${items.filter((i) => i.aisle === aisle).map((i) => `${i.done ? '[x]' : '[ ]'} ${i.name}: ${amountText(i)}`).join('\n')}`)
  .join('\n\n');
