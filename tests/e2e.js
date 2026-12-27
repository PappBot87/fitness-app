// A full pretend workout in a phone-sized browser, including closing the app
// half way, going offline, backup/restore and an app update. Uses a throwaway
// browser profile, so no test data is left anywhere.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { APP_VERSION } from '../src/version.js';
import { start, rows, logSet, doWorkout } from './harness.js';

const { site, work, url, context, close } = await start();
const shots = process.env.SHOTS;
const errors = [];
const open = async () => {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  return page;
};
const shot = (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`) });
const saved = (page) => page.locator('.set-row.saved');
const tab = (page, name) => page.locator('#nav').getByRole('button', { name, exact: true }).click();
const settings = async (page) => { await tab(page, 'Today'); await page.getByRole('button', { name: 'Settings' }).click(); };

let page = await open();
await page.getByRole('button', { name: 'Create my plan' }).waitFor();
await shot(page, 'setup');
await page.getByLabel('Shoulder').check();
await page.getByRole('button', { name: 'Create my plan' }).click();
await page.getByRole('button', { name: 'Start workout' }).waitFor();
await shot(page, 'today');
await page.evaluate(() => navigator.serviceWorker.ready);
await page.getByRole('button', { name: 'Start workout' }).click();

await page.locator('#workout-step .tick input').first().check();
await page.locator('.dock').getByRole('button', { name: /^Next: Dumbbell squat to bench/ }).click();

// The weight is asked for once, then every set is one tap.
await page.locator('.dock').getByRole('button', { name: 'Log set' }).click();
let sheet = page.locator('dialog');
await sheet.getByRole('button', { name: 'Log set' }).click();
await sheet.getByText('Enter the weight first.').waitFor();
await sheet.getByLabel('lb', { exact: true }).fill('20');
await sheet.getByRole('button', { name: 'More reps' }).click();
await sheet.getByRole('button', { name: '4+' }).click();
await sheet.getByRole('button', { name: 'Log set' }).click();
await saved(page).first().waitFor();
await page.locator('#ring').getByText('Rest', { exact: true }).waitFor();
// An easy first set suggests one step heavier.
await page.locator('.set-row.now').getByRole('button', { name: 'Set 2 weight: 25' }).waitFor();
await shot(page, 'workout');

// Pain, a note and an extra set are in the options.
await page.getByRole('button', { name: 'Workout options' }).click();
await sheet.getByRole('button', { name: 'Mild' }).click();
await sheet.getByPlaceholder(/How it felt/).fill('Bench at the lowest hole');
await sheet.getByRole('button', { name: 'Add a set' }).click();
await page.keyboard.press('Escape');
await page.getByText('Note: Bench at the lowest hole').waitFor();
assert.equal(await page.locator('.set-row').count(), 3);

// Close the app completely and reopen it offline.
await page.close();
await context.setOffline(true);
page = await open();
sheet = page.locator('dialog');
// It opens on the workout, where you left it.
await page.getByRole('heading', { name: 'Dumbbell squat to bench' }).waitFor();
assert.equal(await saved(page).count(), 1);
await page.locator('#ring').waitFor();
assert.ok(await page.locator('.media img').first().evaluate((i) => i.decode().then(() => i.naturalWidth > 0)));
// The demo opens offline and Android's back returns to the workout with the rest still counting.
await page.getByRole('button', { name: /View form/ }).click();
await page.getByRole('heading', { name: 'Form cues' }).waitFor();
await page.getByText('The video needs internet').waitFor();
await page.locator('#timer').getByText('Rest').waitFor();
await page.goBack();
await page.locator('#workout-step').waitFor();

// Edit the saved set, remove the extra one, pause and resume, then do the rest.
await page.getByRole('button', { name: 'Set 1 saved. Edit' }).click();
await sheet.getByLabel('lb', { exact: true }).fill('22.5');
await sheet.getByRole('button', { name: 'Save change' }).click();
await page.getByRole('button', { name: 'Set 1 weight: 22.5' }).waitFor();
await page.getByRole('button', { name: 'Workout options' }).click();
await sheet.getByRole('button', { name: 'Remove last set' }).click();
await sheet.getByRole('button', { name: 'Pause workout' }).click();
const clock = await page.locator('#elapsed').innerText();
await page.waitForTimeout(1300);
assert.equal(await page.locator('#elapsed').innerText(), clock);
await page.locator('.dock').getByRole('button', { name: 'Resume workout' }).click();
await logSet(page);
assert.equal(await doWorkout(page), 10);
await page.getByText('You earned 160 XP').waitFor();
await sheet.getByRole('button', { name: 'Done' }).click();
const session = (await rows(page, 'sessions'))[0];
assert.equal(session.status, 'done');
assert.equal(session.pain['squat-bench'].level, 1);
assert.equal(session.checks['warm-0'], true);

await tab(page, 'Train');
await page.locator('.badge', { hasText: 'Done' }).waitFor();
await shot(page, 'train');
await page.getByRole('button', { name: 'Exercises', exact: true }).click();
await page.getByRole('button', { name: 'History of Dumbbell squat to bench' }).click();
await sheet.getByText('22.5 lb × 9').waitFor();
await shot(page, 'history');
await page.keyboard.press('Escape');

await settings(page);
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export backup file' }).click()]);
const backup = join(work, 'backup.json');
await download.saveAs(backup);
assert.equal(JSON.parse(readFileSync(backup)).stores.sets.length, 12);
const [sheetFile] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export spreadsheet/ }).click()]);
assert.equal(readFileSync(await sheetFile.path(), 'utf8').split('\r\n').filter((l) => l.startsWith('"set"')).length, 12);
// The automatic copy made after the workout restores by itself, and the state before it is kept too.
await page.reload();
await settings(page);
await page.getByText(/Automatic copies/).click();
await page.evaluate(() => new Promise((r) => { const o = indexedDB.open('fitness'); o.onsuccess = () => { const t = o.result.transaction('sets', 'readwrite'); t.objectStore('sets').clear(); t.oncomplete = () => { o.result.close(); r(); }; }; }));
await page.getByRole('button', { name: 'Restore', exact: true }).first().click();
await page.getByRole('button', { name: 'Tap again to restore' }).click();
await page.getByText('Backup restored.').waitFor();
assert.equal((await rows(page, 'sets')).length, 12);
await settings(page);
await page.getByText('Automatic copies (2)').waitFor();
await context.setOffline(false);

// Ship a new version: the app must not reload by itself, and data must survive.
writeFileSync(join(site, 'src/version.js'), "export const APP_VERSION = '9.9.9';\n");
execFileSync('node', [join(site, 'scripts/build-sw.js')]);
await page.reload();
await settings(page);
await page.getByText('An update is ready').waitFor({ timeout: 20000 });
await page.getByText(`Version ${APP_VERSION}`).waitFor();
await page.getByRole('button', { name: 'Update now' }).click();
await page.waitForLoadState('load');
await settings(page);
await page.getByText('Version 9.9.9').waitFor({ timeout: 20000 });
assert.equal((await rows(page, 'sets')).length, 12);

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
assert.equal((await rows(page, 'sets')).length, 12);

assert.deepEqual(errors, []);
await close();
console.log('Pretend workout passed. Test data removed.');
