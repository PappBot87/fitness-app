import { STORES } from './db.js';

export async function exportData(db, appVersion, now = new Date()) {
  const stores = {};
  for (const s of STORES) stores[s] = await db.all(s);
  return { app: 'fitness-app', appVersion, schema: db.version, exportedAt: now.toISOString(), stores };
}

export function validateBackup(data, schema) {
  if (!data || data.app !== 'fitness-app' || !data.stores) throw new Error('This is not a backup from this app.');
  if (!(data.schema <= schema)) throw new Error('This backup is from a newer version. Update the app first.');
  for (const s of STORES) {
    // Backups from older versions do not have the newer stores.
    if (data.stores[s] === undefined && data.schema < schema) continue;
    const rows = data.stores[s];
    const key = s === 'kv' ? 'key' : 'id';
    if (!Array.isArray(rows) || rows.some((r) => !r || typeof r[key] !== 'string')) {
      throw new Error('This backup file is damaged. Nothing was changed.');
    }
  }
  return data;
}

export async function importData(db, data) {
  validateBackup(data, db.version);
  await db.replaceAll(data.stores);
}
