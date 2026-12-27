// Offline rules that turn logged sets into the next target.
// rir = "reps left in the tank" at the end of a set (0 = nothing left, 4 = four or more).
export const XP_PER_WORKOUT = 100;
export const XP_PER_SET = 5;
export const XP_PER_LEVEL = 500;

export function nextWeight(sets, { repMax, repMin, step = 5, max = 90 }) {
  if (!sets.length) return null;
  const top = Math.max(...sets.map((s) => s.weight));
  const work = sets.filter((s) => s.weight === top);
  const clamp = (w) => Math.min(max, Math.max(0, w));
  if (work.some((s) => s.reps < repMin || s.rir === 0)) {
    return { weight: clamp(top - step), why: 'Last time was very hard, so go a little lighter.' };
  }
  if (work.every((s) => s.rir >= 4) || work.every((s) => s.reps >= repMax && s.rir >= 2)) {
    if (top >= max) return { weight: max, why: 'You are at your heaviest weight. Add reps instead.' };
    return { weight: clamp(top + step), why: 'Last time looked easy, so try a bit heavier.' };
  }
  return { weight: top, why: 'Same as last time. Aim for one more rep.' };
}

// About 10% lower, rounded down to a weight you can load.
export const lighterWeight = (w, step = 5) => (w > 0 ? Math.max(Math.min(w, step), Math.floor((w * 0.9) / step + 1e-9) * step) : w);

// Sets of an exercise from the most recent session that has any.
export function lastPerformance(exId, sessions, sets, excludeSessionId) {
  const ordered = sessions
    .filter((s) => s.id !== excludeSessionId)
    .sort((a, b) => b.startedAt - a.startedAt);
  for (const session of ordered) {
    const mine = sets.filter((s) => s.sessionId === session.id && s.exId === exId).sort((a, b) => a.n - b.n);
    if (mine.length) return { session, sets: mine };
  }
  return null;
}

// The working weight to show: a manual correction wins until you train that exercise again.
export function currentWeight(exId, sessions, sets, override, rules, excludeSessionId) {
  // Lighter days were easy on purpose, so they do not lower your next normal weight.
  const last = lastPerformance(exId, sessions.filter((s) => !s.lighter), sets, excludeSessionId)
    ?? lastPerformance(exId, sessions, sets, excludeSessionId);
  if (override && (!last || override.at > last.session.startedAt)) {
    return { weight: override.weight, why: 'You set this weight yourself.', last };
  }
  if (!last) return { weight: null, why: '', last: null };
  // Discomfort (2 = moderate, 3 = bad) never leads to more weight.
  const pain = last.session.pain?.[exId]?.level || 0;
  if (pain >= 2) {
    const top = Math.max(...last.sets.map((s) => s.weight));
    return { weight: lighterWeight(top, rules.step), why: 'You reported discomfort last time, so start lighter. Stop or swap this move if it comes back.', last };
  }
  return { ...nextWeight(last.sets, rules), last };
}

export function xpTotal(sessions, sets) {
  return sessions.filter((s) => s.status === 'done').reduce((sum, s) => {
    const n = sets.filter((x) => x.sessionId === s.id).length;
    return n ? sum + XP_PER_WORKOUT + n * XP_PER_SET : sum;
  }, 0);
}

export const levelFor = (xp) => ({ level: Math.floor(xp / XP_PER_LEVEL) + 1, into: xp % XP_PER_LEVEL, size: XP_PER_LEVEL });
