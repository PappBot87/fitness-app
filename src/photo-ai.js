// Food photo estimates through a small private backend (see backend/).
// The address and app code stay in localStorage on this phone, so they are never part of a backup file.
// The AI key is only in the backend. A photo is sent only after a tap on "Estimate calories".
const KEY = 'photo-ai';

export const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
export const save = (url, code) => localStorage.setItem(KEY, JSON.stringify({ url, code, agreed: true }));
export const forget = () => localStorage.removeItem(KEY);
export const ready = () => { const s = saved(); return Boolean(s.agreed && s.url && s.code); };

// Returns a clean https address, or null.
export function cleanUrl(text) {
  try {
    const u = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
    return u.protocol === 'https:' && u.hostname.includes('.') ? `${u.origin}/` : null;
  } catch { return null; }
}

export const MESSAGES = {
  offline: 'No answer from your backend. Check your internet and the address in Settings, or type the numbers yourself.',
  refused: 'The backend refused this app. Check the setup steps.',
  setup: 'The backend is missing a setting. Check the setup steps.',
  key: 'The backend\'s AI key was not accepted. Check it in Cloudflare.',
  code: 'The app code does not match the one in Cloudflare. Fix it in Settings.',
  budget: 'Your spending limit is reached, so no more photos can be estimated for now. Type the numbers yourself.',
  daily: 'Today\'s photo limit is reached. Type the numbers yourself.',
  photo: 'That photo could not be used. Try another one.',
  unclear: 'No usable estimate came back. Try a clearer photo or type the numbers yourself.',
  busy: 'The estimate service is not answering. Try again in a minute, or type the numbers yourself.',
};

export class PhotoError extends Error {
  constructor(code) { super(MESSAGES[code] || MESSAGES.busy); this.code = code; }
}

async function call({ url, code }, options, wait) {
  let res;
  try {
    res = await fetch(url, { ...options, headers: { authorization: `Bearer ${code}`, ...options.headers }, signal: AbortSignal.timeout(wait), credentials: 'omit', referrerPolicy: 'strict-origin' });
  } catch { throw new PhotoError('offline'); }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new PhotoError(body?.error || 'busy');
  return body;
}

// Free check of the address and code. Sends no photo.
export const status = (settings = saved()) => call(settings, { method: 'GET' }, 10_000);

export async function estimate(photo, note = '') {
  const a = await call(saved(), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ image: photo.split(',')[1], note }),
  }, 60_000);
  if (![a.kcal, a.low, a.high, a.protein].every(Number.isFinite) || !Array.isArray(a.items)) throw new PhotoError('unclear');
  return a;
}
