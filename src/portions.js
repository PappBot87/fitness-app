// Portion comparisons and the "usual / planned" helper. Pure functions. Everything here is rough.
export const COMPARISONS = [
  { name: 'Your palm', size: 'cooked meat, fish or tofu', grams: '85 to 115 g' },
  { name: 'Your fist', size: 'about a cup: cooked rice, pasta or fruit', grams: '150 to 200 g' },
  { name: 'A cupped hand', size: 'about half a cup: cooked grains or beans', grams: '75 to 100 g' },
  { name: 'Your thumb', size: 'about a tablespoon: oil, butter or nut butter', grams: '10 to 15 g' },
  { name: 'A deck of cards', size: 'cooked meat or fish', grams: '85 to 100 g' },
  { name: 'A tennis ball', size: 'one piece of fruit, or a scoop of rice', grams: '100 to 150 g' },
];

// Calories of the planned portion minus the usual one. null when the calories are not known.
export const portionDiff = (perServing, usual, planned) => (Number.isFinite(perServing) ? Math.round(perServing * (planned - usual)) : null);

const key = (name) => String(name || '').trim().toLowerCase();

// `memory` is kv.portionMemory: {food name: {servings}}. It only changes when the person accepts it.
export const usualFor = (memory, name) => (key(name) && memory && Object.hasOwn(memory, key(name)) ? memory[key(name)].servings : null);
export const rememberPortion = (memory, name, servings) => (key(name) && servings > 0 ? { ...memory, [key(name)]: { servings } } : { ...memory });
export function forgetPortion(memory, name) {
  const next = { ...memory };
  delete next[key(name)];
  return next;
}
