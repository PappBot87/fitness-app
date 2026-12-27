// On-phone storage. Every schema change is a NEW entry in MIGRATIONS; never edit or
// remove an old one, so updates keep existing data.
export const DB_NAME = 'fitness';
export const STORES = ['kv', 'plans', 'sessions', 'sets', 'body', 'food', 'cardio', 'daily', 'photos', 'reports', 'health', 'weighins', 'goalItems', 'changes'];

// A weight saved before version 4 had a date but no time.
export const weighinFromBody = (row) => (row?.weight > 0
  ? { id: `w-${row.date}`, date: row.date, at: null, lb: row.weight, note: '', source: 'manual', sourceId: null } : null);

export const MIGRATIONS = [
  (db) => {
    db.createObjectStore('kv', { keyPath: 'key' });
    db.createObjectStore('plans', { keyPath: 'id' });
    db.createObjectStore('sessions', { keyPath: 'id' });
    db.createObjectStore('sets', { keyPath: 'id' });
  },
  // v2: Stage B. Row shapes are documented in docs/DATA.md.
  (db) => {
    for (const s of ['body', 'food', 'cardio', 'daily', 'photos', 'reports']) db.createObjectStore(s, { keyPath: 'id' });
  },
  // v3: daily numbers from a watch.
  (db) => { db.createObjectStore('health', { keyPath: 'id' }); },
  // v4: every weigh-in kept on its own (the body row stays as the day's value), separate goals,
  // and a log of plan changes. Existing weights are copied, never moved.
  (db, tx) => {
    for (const s of ['weighins', 'goalItems', 'changes']) db.createObjectStore(s, { keyPath: 'id' });
    const target = tx.objectStore('weighins');
    tx.objectStore('body').openCursor().onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      const w = weighinFromBody(cursor.value);
      if (w) target.put(w);
      cursor.continue();
    };
  },
];

const request = (r) => new Promise((res, rej) => {
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const done = (tx) => new Promise((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = tx.onabort = () => rej(tx.error);
});

export async function openDb({ idb = globalThis.indexedDB, name = DB_NAME, migrations = MIGRATIONS } = {}) {
  const open = idb.open(name, migrations.length);
  open.onupgradeneeded = (e) => {
    for (let v = e.oldVersion; v < migrations.length; v++) migrations[v](open.result, open.transaction);
  };
  const db = await request(open);
  db.onversionchange = () => db.close();
  const store = (s, mode = 'readonly') => db.transaction(s, mode).objectStore(s);
  const write = async (s, fn) => {
    const tx = db.transaction(s, 'readwrite');
    fn(tx.objectStore(s));
    await done(tx);
  };
  return {
    version: db.version,
    get: (s, key) => request(store(s).get(key)),
    all: (s) => request(store(s).getAll()),
    put: (s, value) => write(s, (o) => o.put(value)),
    del: (s, key) => write(s, (o) => o.delete(key)),
    // Replace all data in one transaction: either everything lands or nothing changes.
    async replaceAll(data) {
      const tx = db.transaction(STORES, 'readwrite');
      try {
        for (const s of STORES) {
          const o = tx.objectStore(s);
          o.clear();
          for (const row of data[s] || []) o.put(row);
        }
      } catch (err) {
        tx.abort();
        throw err;
      }
      await done(tx);
    },
    close: () => db.close(),
  };
}
