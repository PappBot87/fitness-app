// Timers store the END time, so they stay right even if the screen locks or the app closes.
export const secondsLeft = (endsAt, now = Date.now()) => (endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : 0);
export const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
