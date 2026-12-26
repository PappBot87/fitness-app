// Small Spotify client: PKCE sign-in (no secret) and remote control of the Spotify app.
// Tokens stay in localStorage on this phone, so they are never part of a backup file.
// Rules: https://developer.spotify.com/documentation/web-api
const KEY = 'spotify';
const SCOPES = 'user-read-playback-state user-modify-playback-state playlist-read-private';
const API = 'https://api.spotify.com/v1';
const TOKEN = 'https://accounts.spotify.com/api/token';

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const write = (v) => localStorage.setItem(KEY, JSON.stringify(v));
export const clientId = () => read().clientId || '';
export const connected = () => Boolean(read().refresh);
export const disconnect = () => write({ clientId: clientId() });
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

export class SpotifyError extends Error {
  constructor(code, wait = 0) { super(code); this.code = code; this.wait = wait; }
}

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomText = () => base64url(crypto.getRandomValues(new Uint8Array(48)));
export const challengeFor = async (verifier) => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));

export async function signIn(id) {
  const verifier = randomText();
  const state = randomText();
  write({ clientId: id, verifier, state });
  const q = new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: redirectUri(), state, scope: SCOPES, code_challenge_method: 'S256', code_challenge: await challengeFor(verifier) });
  location.assign(`https://accounts.spotify.com/authorize?${q}`);
}

const net = async (url, options) => {
  try { return await fetch(url, { ...options, signal: AbortSignal.timeout(8000) }); } catch { throw new SpotifyError('offline'); }
};

async function requestToken(fields) {
  const res = await net(TOKEN, { method: 'POST', body: new URLSearchParams(fields) });
  if (!res.ok) {
    const error = (await res.json().catch(() => ({}))).error;
    if (error === 'invalid_grant') { disconnect(); throw new SpotifyError('signin'); }
    throw new SpotifyError(res.status === 400 || res.status === 401 ? 'setup' : 'busy');
  }
  const t = await res.json();
  write({ clientId: fields.client_id, access: t.access_token, refresh: t.refresh_token || fields.refresh_token, expires: Date.now() + (t.expires_in - 60) * 1000 });
}

// Finishes sign-in when Spotify sends you back. Returns null when this was a normal page load.
export async function finishSignIn() {
  const q = new URLSearchParams(location.search);
  const saved = read();
  if (!q.has('state') || !(q.has('code') || q.has('error'))) return null;
  history.replaceState(null, '', redirectUri());
  if (!saved.state || q.get('state') !== saved.state) return false;
  if (q.has('error')) { disconnect(); return false; }
  await requestToken({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), client_id: saved.clientId, code_verifier: saved.verifier });
  return true;
}

let refreshing = null; // one refresh at a time: Spotify may retire the old token
async function token(force = false) {
  const t = read();
  if (!t.refresh) throw new SpotifyError('signin');
  if (!force && t.expires > Date.now()) return t.access;
  refreshing ||= requestToken({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: t.clientId }).finally(() => { refreshing = null; });
  await refreshing;
  return read().access;
}

async function call(method, path, body, retry = true) {
  const res = await net(API + path, { method, headers: { Authorization: `Bearer ${await token()}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  if (res.status === 401 && retry) { await token(true); return call(method, path, body, false); }
  if (res.status === 404) throw new SpotifyError('nodevice');
  if (res.status === 403) throw new SpotifyError('refused');
  if (res.status === 429) throw new SpotifyError('busy', Number(res.headers.get('Retry-After')) || 30);
  if (!res.ok) throw new SpotifyError('busy');
  return res.status === 200 ? res.json().catch(() => null) : null;
}

export async function nowPlaying() {
  const p = await call('GET', '/me/player');
  if (!p?.item) return null;
  return { playing: Boolean(p.is_playing), title: p.item.name, artist: (p.item.artists || []).map((a) => a.name).join(', ') || p.item.show?.name || '', link: p.item.external_urls?.spotify || 'https://open.spotify.com' };
}
export async function playlists() {
  const list = (await call('GET', '/me/playlists?limit=50'))?.items || [];
  return list.filter(Boolean).map((p) => ({ name: p.name, uri: p.uri }));
}

// With no active player, use this phone if Spotify is open on it.
async function play(body) {
  try { await call('PUT', '/me/player/play', body); } catch (err) {
    if (err.code !== 'nodevice') throw err;
    const devices = (await call('GET', '/me/player/devices'))?.devices || [];
    const phone = devices.find((d) => d.id && !d.is_restricted && d.type === 'Smartphone');
    if (!phone) throw err;
    await call('PUT', `/me/player/play?device_id=${encodeURIComponent(phone.id)}`, body);
  }
}
export const commands = {
  play: () => play(),
  playlist: (uri) => play({ context_uri: uri }),
  pause: () => call('PUT', '/me/player/pause'),
  next: () => call('POST', '/me/player/next'),
  previous: () => call('POST', '/me/player/previous'),
};
