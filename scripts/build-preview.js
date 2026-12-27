// Builds a copy of the app for a private preview page, with made-up sample data and nothing that a sandboxed page refuses.
// Usage: node scripts/build-preview.js <folder>
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const out = process.argv[2];
if (!out) throw new Error('Give an output folder.');
mkdirSync(`${out}/tests`, { recursive: true });
for (const f of ['src', 'assets', 'styles.css']) cpSync(f, `${out}/${f}`, { recursive: true });
cpSync('tests/sample.js', `${out}/tests/sample.js`);
const edit = (file, pairs) => {
  let s = readFileSync(`${out}/${file}`, 'utf8');
  for (const [from, to] of pairs) { if (!s.includes(from)) throw new Error(`${file}: not found: ${from}`); s = s.replace(from, to); }
  writeFileSync(`${out}/${file}`, s);
};
// The preview frame blocks YouTube, so the button opens the video on YouTube instead.
edit('src/features/demo.js', [
  ["localStorage.getItem('videos') === 'on' && navigator.onLine", 'false'],
  ["`<button data-do=\"demo.video\">${icon('play', 20)} Watch the video</button><p class=\"s\">Plays here from YouTube, which may show ads or collect data. After this, videos open by themselves.</p>`",
    "`<a class=\"btn\" style=\"display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;border-radius:14px;background:var(--grad);color:var(--on-violet);font-weight:600;text-decoration:none\" href=\"${esc(m.url)}\" target=\"_blank\" rel=\"noopener\">${icon('play', 20)} Watch on YouTube</a><p class=\"s\">In the real app this plays right here. This preview page is not allowed to show YouTube.</p>`"],
]);
edit('src/app.js', [["if (!('serviceWorker' in navigator)) return;", 'return;']]);
const page = readFileSync('index.html', 'utf8')
  .replace('<title>FitApp</title>', '<title>FitApp V3 preview</title>\n<meta name="claude:search" content="Working preview of a personal fitness app in dark violet: today, workouts, food, progress and health screens. A person can tap through it, log sets, meals and weight. All data is made up and stays in the browser.">')
  .replace(/<link rel="manifest".*\n/, '')
  .replace('<script type="module" src="src/app.js"></script>', `<script type="module">
import { sample, watch } from './tests/sample.js';
import { openDb } from './src/db.js';
try {
  await openDb();
  const db = await new Promise((res, rej) => { const o = indexedDB.open('fitness'); o.onsuccess = () => res(o.result); o.onerror = () => rej(o.error); });
  const data = { ...sample({ days: 90 }), ...watch() };
  await new Promise((res, rej) => {
    const tx = db.transaction(Object.keys(data), 'readwrite');
    const has = tx.objectStore('kv').get('profile');
    has.onsuccess = () => { if (!has.result) for (const [store, rows] of Object.entries(data)) for (const row of rows) tx.objectStore(store).put(row); };
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
  db.close();
} catch (e) { console.warn('Sample data not loaded', e); }
await import('./src/app.js');
</script>`);
writeFileSync(`${out}/index.html`, page);
