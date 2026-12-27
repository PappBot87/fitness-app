// Serves a copy of the app and opens a throwaway phone-sized browser profile.
import { createServer } from 'node:http';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webmanifest': 'application/manifest+json' };

export async function start({ scale } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'fit-'));
  const site = join(work, 'site');
  for (const f of ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'src', 'assets', 'scripts']) cpSync(f, join(site, f), { recursive: true });
  writeFileSync(join(site, 'package.json'), '{"type":"module"}');
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname.replace(/^\/$/, '/index.html');
    try {
      const body = readFileSync(join(site, path));
      res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  }).listen(0);
  const context = await chromium.launchPersistentContext(join(work, 'profile'), { ...devices['Galaxy S9+'], viewport: { width: 384, height: 824 }, ...(scale && { deviceScaleFactor: scale }), acceptDownloads: true });
  return {
    work, site, context,
    url: `http://localhost:${server.address().port}/`,
    async close() { await context.close(); server.close(); rmSync(work, { recursive: true, force: true }); },
  };
}

// Put rows straight into the app's database, for tests that need history. The app must have been opened once.
export const seed = (page, stores) => page.evaluate((data) => new Promise((res, rej) => {
  const open = indexedDB.open('fitness');
  open.onerror = () => rej(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction(Object.keys(data), 'readwrite');
    for (const [s, rows] of Object.entries(data)) for (const r of rows) tx.objectStore(s).put(r);
    tx.oncomplete = () => { open.result.close(); res(); };
    tx.onerror = () => rej(tx.error);
  };
}), stores);
