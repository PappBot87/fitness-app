// Optional lookup of a barcode in Open Food Facts, a free public database (openfoodfacts.org, Open Database Licence).
// Only the barcode number is sent, only when you tap the button. Nothing about you goes with it.
const HOST = 'https://world.openfoodfacts.org/api/v2/product/';
const FIELDS = 'product_name,brands,serving_size,serving_quantity,nutriments';
const KEYS = { kcal: 'energy-kcal', protein: 'proteins', carbs: 'carbohydrates', fat: 'fat', fibre: 'fiber' };
const LIMIT = { kcal: 10000, protein: 500, carbs: 1000, fat: 500, fibre: 200 };

// One portion of the product, or null when the calories are unknown. Values nobody entered stay null, never 0.
export function readProduct(json) {
  const p = json?.status === 1 && json.product;
  if (!p) return null;
  const n = p.nutriments || {};
  const read = (suffix) => Object.fromEntries(Object.entries(KEYS).map(([k, name]) => {
    const raw = n[`${name}_${suffix}`];
    const v = raw === '' || raw == null ? NaN : Number(raw);
    return [k, v >= 0 && v <= LIMIT[k] ? Math.round(v * 10) / 10 : null];
  }));
  const grams = Number(p.serving_quantity);
  const text = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
  let values = read('serving');
  let portion = text(p.serving_size).slice(0, 40);
  if (values.kcal === null && grams > 0 && grams <= 2000) values = Object.fromEntries(Object.entries(read('100g')).map(([k, v]) => [k, v === null ? null : Math.round(v * grams) / 100]).map(([k, v]) => [k, v === null ? null : Math.round(v * 10) / 10]));
  if (values.kcal === null || !portion) { values = read('100g'); portion = '100 g'; }
  if (values.kcal === null) return null;
  const brand = text(p.brands).split(',')[0].trim();
  const name = text(p.product_name) || brand;
  if (!name) return null;
  return { name: (brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name} (${brand})` : name).slice(0, 80), portion, ...values };
}

export async function lookupBarcode(code) {
  if (!/^\d{6,14}$/.test(code)) return null;
  const res = await fetch(`${HOST}${code}.json?fields=${FIELDS}`, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Food database answered ${res.status}`);
  return readProduct(await res.json());
}
