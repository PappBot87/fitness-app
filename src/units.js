// Weights are always stored in lb. These only change what is shown or typed.
const LB_PER_KG = 2.2046226218;
export const toLb = (v, unit) => (unit === 'kg' ? Math.round(v * LB_PER_KG * 100) / 100 : v);
export const fromLb = (lb, unit) => (unit === 'kg' ? lb / LB_PER_KG : lb);
export const shownWeight = (lb, unit, places = 1) => String(Number(fromLb(lb, unit).toFixed(places)));
