// Pure maths for the workout screen, checked by node --test.
import { byId } from './exercises.js';
// Time without any tap that is too long to be training, for example a workout left open overnight. It does not count.
export const IDLE_LIMIT = 60 * 60000;
export function idleGap(s, sets, now) {
  if (s.pausedAt) return 0;
  const last = Math.max(s.startedAt, s.touchedAt || 0, ...sets.filter((x) => x.sessionId === s.id).map((x) => x.at));
  return now - last > IDLE_LIMIT ? now - last : 0;
}
export const pausedFor = (s, now) => (s.pausedMs || 0) + (s.pausedAt ? now - s.pausedAt : 0);
// Active time, from timestamps, so locking the phone or closing the app never loses or adds any.
export const elapsedMs = (s, now) => Math.max(0, (s.finishedAt || now) - s.startedAt - pausedFor(s, s.finishedAt || now));
export const clockLong = (ms) => {
  const t = Math.floor(ms / 1000);
  const [h, m, s] = [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60];
  return `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
export const durationText = (ms) => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`; };

// Rough length of a planned day, to the nearest 5 minutes. 40 seconds a set (each side), plus rest, warm-up, cardio and cooldown.
export function estimateMinutes(day) {
  const lifts = day.exercises.reduce((sum, x) => sum + x.sets * (40 * (byId[x.exId]?.perSide ? 2 : 1) + x.rest), 0) / 60;
  const cardio = day.finisher.reduce((sum, x) => sum + (parseInt(x.target, 10) || 0), 0);
  return Math.max(5, Math.round((7 + lifts + cardio + 3) / 5) * 5);
}

// Two lighter sets before a main lift, once the working weight is worth warming up for.
export function warmupSets(weight, step = 5) {
  if (!(weight >= 20)) return [];
  const round = (w) => Math.max(step, Math.floor(w / step) * step);
  return [{ weight: round(weight * 0.5), reps: 8 }, { weight: round(weight * 0.75), reps: 4 }];
}

// Weight lifted: both dumbbells count when you hold one in each hand; both sides count on one-sided moves.
export function setVolume(set, e) {
  if (e?.unit !== 'lb' || !(set.weight > 0) || !(set.reps > 0)) return 0;
  const hands = e.machine || e.perSide && e.oneHand ? 1 : 2;
  return set.weight * hands * set.reps * (e.perSide ? 2 : 1);
}

// Heaviest set and best reps at a weight, against everything finished before this workout.
export function newRecords(session, sessions, sets, exercises) {
  const before = new Set(sessions.filter((s) => s.status === 'done' && s.id !== session.id && s.startedAt < session.startedAt).map((s) => s.id));
  const out = [];
  for (const exId of new Set(sets.filter((s) => s.sessionId === session.id).map((s) => s.exId))) {
    if (exercises[exId]?.unit !== 'lb') continue;
    const old = sets.filter((s) => s.exId === exId && before.has(s.sessionId) && s.weight > 0);
    if (!old.length) continue; // a first time is a starting point, not a record
    const mine = sets.filter((s) => s.exId === exId && s.sessionId === session.id && s.weight > 0);
    if (!mine.length) continue;
    const top = Math.max(...mine.map((s) => s.weight));
    const best = Math.max(...old.map((s) => s.weight));
    if (top > best) { out.push({ exId, kind: 'weight', weight: top, before: best }); continue; }
    const reps = (list, w) => Math.max(0, ...list.filter((s) => s.weight >= w).map((s) => s.reps));
    const r = reps(mine, top);
    if (reps(old, top) && r > reps(old, top)) out.push({ exId, kind: 'reps', weight: top, reps: r, before: reps(old, top) });
  }
  return out;
}
