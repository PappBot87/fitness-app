// A full pretend workout in a phone-sized browser, including closing the app
// half way, going offline, backup/restore and an app update. Uses a throwaway
// browser profile, so no test data is left anywhere.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const work = mkdtempSync(join(tmpdir(), 'fit-'));
const site = join(work, 'site');
for (const f of ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'src', 'assets', 'scripts']) cpSync(f, join(site, f), { recursive: true });
writeFileSync(join(site, 'package.json'), '{"type":"module"}');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/^\/$/, '/index.html');
  try {
    const body = readFileSync(join(site, path));
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
const shots = process.env.SHOTS;

const context = await chromium.launchPersistentContext(join(work, 'profile'), { ...devices['Galaxy S9+'], viewport: { width: 384, height: 824 }, acceptDownloads: true });
const errors = [];
const open = async () => {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  return page;
};
const shot = (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`) });
const saved = (page) => page.locator('.set.done');

let page = await open();
await page.getByRole('button', { name: 'Create my plan' }).waitFor();
await shot(page, 'setup');
await page.getByLabel('Shoulder').check();
await page.getByRole('button', { name: 'Create my plan' }).click();
await page.getByRole('button', { name: 'Start workout' }).waitFor();
await shot(page, 'today');
await page.evaluate(() => navigator.serviceWorker.ready);
await page.getByRole('button', { name: 'Start workout' }).click();

const first = page.locator('#ex-squat-bench .set').first();
await first.getByRole('button', { name: 'Save set' }).click();
await page.getByText('Enter the weight first.').waitFor();
await first.getByLabel('lb', { exact: true }).fill('20');
await first.getByRole('button', { name: 'More reps' }).click();
await first.getByRole('button', { name: '4+' }).click();
await first.getByRole('button', { name: 'Save set' }).click();
await saved(page).first().waitFor();
await page.locator('#timer').getByText('Rest').waitFor();
// Easy first set suggests one step heavier.
const second = page.locator('#ex-squat-bench .set').nth(1);
assert.equal(await second.getByLabel('lb', { exact: true }).inputValue(), '25');
await page.locator('#ex-squat-bench summary').click();
await page.locator('#ex-squat-bench').scrollIntoViewIfNeeded();
await shot(page, 'workout');
await page.getByRole('checkbox').first().check();
await page.waitForTimeout(300);

// Close the app completely and reopen it offline.
await page.close();
await context.setOffline(true);
page = await open();
await page.getByRole('heading', { name: 'Full body A' }).waitFor();
assert.equal(await saved(page).count(), 1);
assert.equal(await page.getByRole('checkbox').first().isChecked(), true);
await page.locator('#timer').waitFor();
assert.ok(await page.locator('#ex-squat-bench img').first().evaluate((i) => i.decode().then(() => i.naturalWidth > 0)));

// Edit the saved set, then log one more.
await page.locator('#ex-squat-bench .set').first().getByLabel('lb', { exact: true }).fill('22.5');
await page.locator('#ex-squat-bench .set').first().getByRole('button', { name: 'Update set' }).click();
await page.locator('#ex-squat-bench .set').nth(1).getByRole('button', { name: '3', exact: true }).click();
await page.locator('#ex-squat-bench .set').nth(1).getByRole('button', { name: 'Save set' }).click();
await page.locator('#ex-squat-bench .set.done').nth(1).waitFor();
// Do the rest of the workout: every set of every lift and every warm-up and cooldown tick.
const sets = page.locator('.set');
const total = await sets.count();
assert.equal(total, 12);
for (let i = 2; i < total; i++) {
  const row = sets.nth(i);
  const weight = row.getByLabel('lb', { exact: true });
  if (await weight.count()) await weight.fill('15');
  await row.getByRole('button', { name: '3', exact: true }).click();
  await row.getByRole('button', { name: 'Save set' }).click();
  await page.locator('.set.done').nth(i).waitFor();
}
const ticks = page.getByRole('checkbox');
for (let i = 0; i < await ticks.count(); i++) await ticks.nth(i).check();
await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Finish workout' }).click();
await page.getByText('You earned 160 XP').waitFor();

await page.getByRole('button', { name: 'Week', exact: true }).click();
await page.getByText('Done', { exact: true }).waitFor();
await shot(page, 'week');
await page.getByRole('button', { name: 'History' }).click();
await page.getByText('View and edit sets').click();
assert.equal(await page.locator('.set').first().getByLabel('lb', { exact: true }).inputValue(), '22.5');
await shot(page, 'history');

await page.getByRole('button', { name: 'Settings', exact: true }).click();
await page.getByText('Watch not connected yet.').waitFor();
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export backup file' }).click()]);
const backup = join(work, 'backup.json');
await download.saveAs(backup);
assert.equal(JSON.parse(readFileSync(backup)).stores.sets.length, 12);
await context.setOffline(false);

// Ship a new version: the app must not reload by itself, and data must survive.
writeFileSync(join(site, 'src/version.js'), "export const APP_VERSION = '1.0.1';\n");
execFileSync('node', [join(site, 'scripts/build-sw.js')]);
await page.reload();
await page.getByRole('button', { name: 'Settings', exact: true }).click();
await page.getByText('An update is ready').waitFor({ timeout: 20000 });
await page.getByText('Version 1.0.0').waitFor();
await page.getByRole('button', { name: 'Update now' }).click();
await page.waitForLoadState('load');
await page.getByRole('button', { name: 'Settings', exact: true }).click();
await page.getByText('Version 1.0.1').waitFor({ timeout: 20000 });
await page.getByRole('button', { name: 'History' }).click();
await page.getByText('View and edit sets').waitFor();

// Restore the backup onto a wiped app.
await page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('fitness');
  r.onsuccess = () => {
    const tx = r.result.transaction(['kv', 'plans', 'sessions', 'sets'], 'readwrite');
    for (const s of ['kv', 'plans', 'sessions', 'sets']) tx.objectStore(s).clear();
    tx.oncomplete = () => { r.result.close(); res(); };
  };
}));
await page.reload();
await page.locator('input[type=file]').setInputFiles(backup);
await page.getByText('Backup restored.').waitFor();
await page.getByRole('button', { name: 'History' }).click();
await page.getByText('View and edit sets').waitFor();

assert.deepEqual(errors, []);
await context.close();
server.close();
rmSync(work, { recursive: true, force: true });
console.log('Pretend workout passed. Test data removed.');
