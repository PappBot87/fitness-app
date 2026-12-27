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
  // Judge a set by the reps it was aimed at then, not by this block's reps.
  if (work.some((s) => s.reps < (s.targetMin ?? repMin) || s.rir === 0)) {
    return { weight: clamp(top - step), why: 'Last time was very hard, so go a little lighter.' };
  }
  if (work.every((s) => s.rir >= 4) || work.every((s) => s.reps >= repMax && s.rir >= 2)) {
    if (top >= max) return { weight: max, why: 'You are at your heaviest weight. Add reps instead.' };
    return { weight: clamp(top + step), why: 'Last time looked easy, so try a bit heavier.' };
  }
  if (work.some((s) => s.reps < repMin)) return { weight: clamp(top - step), why: `This block uses ${repMin} or more reps, so start a little lighter.` };
  if (work.every((s) => s.reps >= repMax) && work.some((s) => s.rir == null)) {
    return { weight: top, why: 'You reached the top of the rep range. Say how many reps you had left, so the app knows when to add weight.' };
  }
  return { weight: top, why: 'Same as last time. Aim for one more rep.' };
}

// About 10% lower, rounded down to a weight you can load.
export const lighterWeight = (w, step = 5) => (w > 0 ? Math.max(Math.min(w, step), Math.floor((w * 0.9) / step + 1e-9) * step) : w);

// After weeks away from a lift, start lower and build back up. Null when the break is short.
export function afterBreak(weight, daysAway, step = 5) {
  if (!(weight > 0) || daysAway < 28) return null;
  const share = daysAway >= 112 ? 0.7 : daysAway >= 56 ? 0.8 : 0.9;
  return Math.max(Math.min(weight, step), Math.floor((weight * share) / step + 1e-9) * step);
}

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
  // Discomfort (2 = moderate, 3 = bad) never leads to more weight. The newest workout with this move counts,
  // also a lighter one, and also when it hurt before any set was saved.
  const hurt = (s) => (s.pain?.[exId]?.level || 0) >= 2;
  const newest = sessions.filter((s) => s.id !== excludeSessionId && (hurt(s) || sets.some((x) => x.sessionId === s.id && x.exId === exId)))
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  const top = Math.max(...last.sets.map((s) => s.weight));
  if (hurt(newest) || hurt(last.session)) {
    const then = sets.filter((x) => x.sessionId === newest.id && x.exId === exId).map((x) => x.weight);
    return { weight: lighterWeight(Math.min(top, ...(then.length ? [Math.max(...then)] : [])), rules.step), why: 'You reported discomfort last time, so start lighter. Stop or swap this move if it comes back.', last };
  }
  const next = nextWeight(last.sets, rules);
  const away = rules.now ? (rules.now - newest.startedAt) / 864e5 : 0;
  const back = afterBreak(Math.min(top, next.weight), away, rules.step);
  if (back !== null) return { weight: back, why: `It has been ${Math.round(away / 7)} weeks since this move, so start lighter and build back up.`, last };
  if (away >= 14 && next.weight > top) return { weight: top, why: 'It has been two weeks or more, so repeat your last weight first.', last };
  return { ...next, last };
}

export function xpTotal(sessions, sets) {
  return sessions.filter((s) => s.status === 'done').reduce((sum, s) => {
    const n = sets.filter((x) => x.sessionId === s.id).length;
    return n ? sum + XP_PER_WORKOUT + n * XP_PER_SET : sum;
  }, 0);
}

export const levelFor = (xp) => ({ level: Math.floor(xp / XP_PER_LEVEL) + 1, into: xp % XP_PER_LEVEL, size: XP_PER_LEVEL });
