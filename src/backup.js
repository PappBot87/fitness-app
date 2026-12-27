import { byId } from './exercises.js';
import { STORES, weighinFromBody } from './db.js';

export async function exportData(db, appVersion, now = new Date()) {
  const stores = {};
  for (const s of STORES) stores[s] = await db.all(s);
  return { app: 'fitness-app', appVersion, schema: db.version, exportedAt: now.toISOString(), stores };
}

const iso = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v);
const number = (v) => typeof v === 'number' && Number.isFinite(v);
const orNull = (v) => v == null || number(v);
const list = (v, test = () => true) => Array.isArray(v) && v.every((x) => x && test(x));
const move = (x) => typeof x.exId === 'string' && Boolean(byId[x.exId]);
const day = (d) => d && typeof d.title === 'string' && list(d.exercises, (x) => move(x) && number(x.sets) && number(x.repMin) && number(x.repMax)) && ['warmup', 'finisher', 'cooldown'].every((k) => list(d[k], move));
// What a row must have so that every screen can show it. Extra fields are fine.
const SHAPE = {
  plans: (r) => number(r.weekIndex) && iso(r.startDate) && r.days?.length > 0 && list(r.days, (d) => iso(d.date) && day(d)),
  sessions: (r) => iso(r.date) && number(r.startedAt) && ['active', 'done'].includes(r.status) && day(r.day),
  sets: (r) => typeof r.sessionId === 'string' && move(r) && number(r.n) && orNull(r.weight) && number(r.reps),
  body: (r) => iso(r.date) && orNull(r.weight) && orNull(r.waist),
  weighins: (r) => iso(r.date) && number(r.lb),
  food: (r) => iso(r.date) && typeof r.name === 'string' && number(r.kcal) && orNull(r.protein),
  cardio: (r) => iso(r.date) && number(r.minutes),
  daily: (r) => iso(r.date), health: (r) => iso(r.date), photos: (r) => iso(r.date),
  goalItems: (r) => typeof r.kind === 'string' && number(r.target),
  changes: (r) => number(r.weekIndex) && typeof r.key === 'string' && typeof r.status === 'string',
  kv: (r) => r.key !== 'profile' || (r.value && iso(r.value.startDate) && [2, 3, 4, 5].includes(r.value.daysPerWeek) && Array.isArray(r.value.equipment ?? [])),
};

export function validateBackup(data, schema) {
  if (!data || data.app !== 'fitness-app' || !data.stores) throw new Error('This is not a backup from this app.');
  if (!(data.schema <= schema)) throw new Error('This backup is from a newer version. Update the app first.');
  for (const s of STORES) {
    // Backups from older versions do not have the newer stores.
    if (data.stores[s] === undefined && data.schema < schema) continue;
    const rows = data.stores[s];
    const key = s === 'kv' ? 'key' : 'id';
    if (!Array.isArray(rows) || rows.some((r) => !r || typeof r[key] !== 'string' || (SHAPE[s] && !SHAPE[s](r)))) {
      throw new Error('This backup file is damaged. Nothing was changed.');
    }
  }
  return data;
}

export async function importData(db, data) {
  validateBackup(data, db.version);
  // Backups made before version 4 keep weights only in the body rows.
  const weighins = data.stores.weighins ?? (data.stores.body || []).map(weighinFromBody).filter(Boolean);
  await db.replaceAll({ ...data.stores, weighins });
}
