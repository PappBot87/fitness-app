// Spotify is replaced by a stand-in here: no real account or network is used.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { start, rows } from './harness.js';

const app = await start();
const { context, url } = app;
const errors = [];
const calls = [];
let authorize, playing = true, active = true, song = 1, tokenCalls = 0, reject401 = false, delay = 0, fail = 0;
await context.route('https://accounts.spotify.com/**', async (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === '/authorize') { authorize = u.searchParams; return route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_uri')}?code=abc&state=${encodeURIComponent(u.searchParams.get('state'))}` } }); }
  tokenCalls++;
  const f = new URLSearchParams(route.request().postData());
  if (f.get('grant_type') === 'authorization_code') {
    assert.equal(createHash('sha256').update(f.get('code_verifier')).digest('base64url'), authorize.get('code_challenge'));
    assert.equal(f.get('redirect_uri'), url);
  } else assert.equal(f.get('refresh_token'), 'r1');
  assert.equal(f.has('client_secret'), false);
  return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { access_token: `a${tokenCalls}`, refresh_token: 'r1', expires_in: 3600 } });
});
await context.route('https://api.spotify.com/**', async (route) => {
  const r = route.request();
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  const u = new URL(r.url());
  const path = u.pathname.replace('/v1/me', '');
  if (delay) await new Promise((res) => setTimeout(res, delay));
  if (reject401) { reject401 = false; return route.fulfill({ status: 401, headers, json: {} }); }
  if (fail) return route.fulfill({ status: fail, headers, json: {} });
  if (path === '/playlists') return route.fulfill({ headers, json: { items: [null, { name: 'Lift <b>mix</b>', uri: 'spotify:playlist:1' }] } });
  if (path === '/player/devices') return route.fulfill({ headers, json: { devices: [{ id: 'phone', type: 'Smartphone', is_restricted: false }] } });
  if (path === '/player' && r.method() === 'GET') return active ? route.fulfill({ headers, json: { is_playing: playing, item: { name: `Song ${song}`, artists: [{ name: 'Test Band' }], external_urls: { spotify: 'https://open.spotify.com/track/1' } } } }) : route.fulfill({ status: 204, headers });
  calls.push(`${r.method()} ${path}${u.search} ${r.postData() || ''}`.trim());
  if (!active && !u.search) return route.fulfill({ status: 404, headers, json: {} });
  active = true;
  if (path.endsWith('/pause')) playing = false;
  if (path.endsWith('/play')) playing = true;
  if (path.endsWith('/next')) song++;
  if (path.endsWith('/previous')) song--;
  return route.fulfill({ status: 204, headers });
});

const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.getByRole('button', { name: 'Create my plan' }).click();
const settings = async () => { await page.locator('#nav').getByRole('button', { name: 'Today', exact: true }).click(); await tab('Settings'); };
const tab = (n) => page.getByRole('button', { name: n, exact: true }).click();
await tab('Settings');
await page.getByLabel('Client ID').fill('nope');
await tab('Connect Spotify');
await page.getByText('does not look like a Client ID').waitFor();
await page.getByLabel('Client ID').fill('0123456789abcdef0123456789abcdef');
if (process.env.SHOTS) await page.locator('#music-setup').screenshot({ path: join(process.env.SHOTS, 'sp-setup.png') });
await tab('Connect Spotify');
await page.getByText('Spotify is connected').waitFor();
assert.equal(page.url(), url);

await page.getByRole('button', { name: 'Start workout' }).click();
const music = page.locator('#music');
await music.getByText('Song 1').waitFor();
await music.getByRole('button', { name: 'Next song' }).click();
await music.getByText('Song 2').waitFor();
await music.getByRole('button', { name: 'Pause music' }).click();
await music.getByRole('button', { name: 'Play music' }).waitFor();
if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'sp-workout.png') });
await music.getByRole('button', { name: 'Previous song' }).click();
await music.getByText('Song 1').waitFor();

// Expired token is renewed once; playlist names are shown as plain text; no active player falls back to the phone.
reject401 = true;
active = false;
await music.getByLabel('Playlist').selectOption({ label: 'Lift <b>mix</b>' });
await music.getByRole('button', { name: 'Pause music' }).waitFor();
assert.equal(tokenCalls, 2);
assert.ok(calls.includes('PUT /player/play?device_id=phone {"context_uri":"spotify:playlist:1"}'));

// A slow or broken Spotify never blocks saving a set.
delay = 3000;
await music.getByRole('button', { name: 'Next song' }).click();
await page.locator('.dock button').click();
await page.locator('.dock').getByRole('button', { name: 'Log set' }).click();
const t0 = Date.now();
await page.locator('dialog [data-sheet="weight"]').fill('20');
await page.locator('dialog').getByRole('button', { name: 'Log set' }).click();
await page.locator('.set-row.saved').waitFor();
assert.ok(Date.now() - t0 < 2000);
assert.equal((await rows(page, 'sets')).length, 1);
delay = 0;
fail = 403;
await music.getByRole('button', { name: 'Next song' }).click();
await music.getByText('Spotify refused that').waitFor();
fail = 0;
await context.setOffline(true);
await context.unroute('https://api.spotify.com/**');
await music.getByRole('button', { name: 'Next song' }).click();
await music.getByText('No internet').waitFor();
await context.setOffline(false);

await settings();
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export backup file' }).click()]);
const { readFileSync } = await import('node:fs');
assert.equal(/"a1"|"a2"|"r1"|0123456789abcdef/.test(readFileSync(await download.path(), 'utf8')), false);
await tab('Disconnect');
await page.getByRole('button', { name: 'Connect Spotify' }).or(page.getByText('Finish your workout before connecting')).waitFor();
assert.deepEqual(errors, []);
await app.close();
console.log('Spotify checks passed with a stand-in.');
