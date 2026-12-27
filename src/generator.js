// Builds each week's workouts from your settings and what you actually did.
// Pure functions: same inputs give the same plan, and everything runs on the phone.
import { byId } from './exercises.js';
import { estimateMinutes } from './workout-math.js';

export const GENERATOR_VERSION = 1;
export const DAY_OFFSETS = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 2, 4, 6], 5: [0, 1, 2, 4, 5] };

export const DEFAULT_PROFILE = {
  bodyUnit: 'lb',
  startDate: null, daysPerWeek: 4, minutes: 50,
  equipment: ['dumbbells', 'bench', 'incline', 'treadmill'],
  protect: [], step: 5, maxWeight: 90, restWalks: true,
};

const utc = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const addDays = (iso, n) => new Date(utc(iso) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export const todayIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const weekIndexFor = (startDate, today) => Math.max(0, Math.floor(daysBetween(startDate, today) / 7));

// Slot pools, easiest first. Day A and day B start at different points; every
// 4 weeks the whole selection moves on, so each month brings variations.
const SLOTS = [
  ['squat', ['squat-bench', 'db-squat']],
  ['hinge', ['db-deadlift', 'glute-bridge']],
  ['push', ['flat-press', 'incline-press', 'push-up']],
  ['pull', ['one-arm-row']],
  ['extra', ['hammer-curl', 'step-up', 'kickback', 'rear-lunge', 'db-curl', 'rear-raise', 'triceps-ext']],
  ['core', ['dead-bug', 'crunch', 'side-plank']],
];

// Gym machines and cables for the same movement slot.
const GYM = {
  squat: ['leg-press'],
  hinge: ['leg-curl', 'seated-leg-curl'],
  push: ['chest-press'],
  pull: ['lat-pulldown', 'cable-row'],
  extra: ['cable-curl', 'pushdown', 'rope-curl'],
  core: ['cable-crunch'],
};

export const slotOf = (id) => SLOTS.find(([slot, pool]) => pool.includes(id) || GYM[slot].includes(id))?.[0] ?? null;
// The arm and leg moves share one slot, so a close variation has to come from the same group.
const CLOSE = [['hammer-curl', 'db-curl', 'cable-curl', 'rope-curl'], ['kickback', 'triceps-ext', 'pushdown'], ['step-up', 'rear-lunge'], ['rear-raise']];
export const closeMoves = (a, b) => slotOf(a) === slotOf(b) && (slotOf(a) !== 'extra' || CLOSE.some((g) => g.includes(a) && g.includes(b)));
export const isMain = (id) => !['extra', 'core'].includes(slotOf(id));

const atGym = (profile) => ({ ...profile, equipment: [...profile.equipment, 'gym', 'dumbbells', 'bench', 'incline', 'treadmill'] });

export function allowed(id, profile) {
  const e = byId[id];
  return e.needs.every((n) => profile.equipment.includes(n))
    && !e.avoid.some((a) => profile.protect.includes(a))
    && (e.unit !== 'lb' || profile.equipment.includes('dumbbells'));
}

function pick(pool, profile, index) {
  const ok = pool.filter((id) => allowed(id, profile));
  return ok.length ? ok[index % ok.length] : null;
}

// Exercises that can replace this one at home or at the gym, leaving out ones already in the day.
export function swapOptions(exId, place, profile, used = []) {
  const slot = slotOf(exId);
  if (!slot) return [];
  const p = place === 'gym' ? atGym(profile) : profile;
  const pool = [...(place === 'gym' ? GYM[slot] : []), ...SLOTS.find(([s]) => s === slot)[1]];
  const ok = pool.filter((id) => id !== exId && !used.includes(id) && allowed(id, p));
  return [...ok.filter((id) => closeMoves(id, exId)), ...ok.filter((id) => !closeMoves(id, exId))];
}

const sized = (ex, exId) => {
  const sec = byId[exId].unit === 'sec';
  return { ...ex, exId, repMin: sec ? 15 : 8, repMax: sec ? 30 : 12 };
};
export const swapExercise = (day, from, to) => ({ ...day, exercises: day.exercises.map((ex) => (ex.exId === from ? sized(ex, to) : ex)) });

// The same day, for home or the gym. Plans are stored as home days; this never changes the plan.
// keep = exercises that already have saved sets and so stay as they are.
export function placeDay(day, homeDay, place, profile, { block = 0, type = 0 } = {}, keep = []) {
  const p = place === 'gym' ? atGym(profile) : profile;
  const used = [...keep];
  const exercises = day.exercises.map((ex, i) => {
    if (keep.includes(ex.exId)) return ex;
    const home = homeDay.exercises[i] ?? ex;
    let id = home.exId;
    const slot = slotOf(id);
    // Bodyweight core work needs no machine, so only the crunch moves to the cable.
    if (place === 'gym' && slot && (slot !== 'core' || id === 'crunch')) {
      const ok = GYM[slot].filter((g) => allowed(g, p) && !used.includes(g));
      if (ok.length) id = ok[(block + type) % ok.length];
    }
    used.push(id);
    return id === home.exId ? { ...home, sets: ex.sets } : sized({ ...home, sets: ex.sets }, id);
  });
  const cardio = p.equipment.includes('treadmill') ? 'walk' : 'march';
  const move = (list) => list.map((it) => (['walk', 'march'].includes(it.exId) ? { ...it, exId: cardio } : it));
  return { ...day, warmup: move(day.warmup), exercises, finisher: move(day.finisher) };
}

// Share of last week's planned workouts that were finished.
export function adherence(previousPlan, sessions) {
  if (!previousPlan) return null;
  const finished = new Set(sessions.filter((s) => s.status === 'done' && s.planId === previousPlan.id).map((s) => s.dayIndex));
  return finished.size / previousPlan.days.length;
}

// Reps and rest for the main lifts in each kind of 4-week block (named in src/coach.js).
const STYLES = { base: { reps: [8, 12], rest: 90 }, muscle: { reps: [8, 12], rest: 90 }, strength: { reps: [6, 10], rest: 105 }, cardio: { reps: [10, 15], rest: 60 } };

// adapt (from src/adapt.js) decides how the week moves; without it, only attendance counts.
export function generateWeek({ profile, weekIndex, previousPlan = null, sessions = [], adapt = null, focus = null, swaps = {}, reps = {} }) {
  const done = adherence(previousPlan, sessions);
  const consistent = done !== null && done >= 0.75;
  const block = Math.floor(weekIndex / 4);
  const gentle = weekIndex < 2;
  // Sets only go up when the week before was mostly completed.
  const prevMain = previousPlan?.baseSets ?? previousPlan?.mainSets ?? 2;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // baseSets is the level to come back to after a lighter week.
  let baseSets = gentle ? 2
    : adapt ? clamp(prevMain + Math.min(1, adapt.setsDelta), 2, 4)
      : consistent ? Math.max(3, prevMain) : done !== null && done < 0.5 ? 2 : prevMain;
  let mainSets = baseSets;
  const prevWalk = previousPlan?.walkMinutes ?? 8;
  let walkMinutes = weekIndex === 0 ? 8
    : adapt ? clamp(prevWalk + Math.min(2, adapt.walkDelta), 5, 25)
      : consistent ? Math.min(25, prevWalk + 1) : prevWalk;
  const bump = adapt?.rirBump ? 1 : 0;
  const steady = adapt?.pace === 'steady';

  const style = STYLES[focus] || STYLES.base;
  const startDate = addDays(profile.startDate, weekIndex * 7);
  let smallSets = 2; // sets of the arm and core moves
  let dropExtra = profile.minutes < 40;
  const build = () => DAY_OFFSETS[profile.daysPerWeek].map((offset, dayIndex) => {
    const type = dayIndex % 2;
    const exercises = [];
    for (const [slot, pool] of SLOTS) {
      if (dropExtra && slot === 'extra') continue;
      let id = pick(pool, profile, slot === 'extra' ? block * 2 + type : block + type);
      if (!id) continue;
      // Accepted swaps stay in place until they run out, unless your settings now rule the new move out.
      if (swaps[id] && allowed(swaps[id], profile)) id = swaps[id];
      if (swaps[id] === null) continue; // left out for now, because it hurt and nothing similar is available
      const e = byId[id];
      const main = slot !== 'extra' && slot !== 'core';
      // Presses keep the higher rep range when the shoulder needs care, and body weight moves always do.
      const range = reps[id] || (main && e.unit === 'lb' && !(slot === 'push' && profile.protect.includes('shoulder')) ? style.reps : [8, 12]);
      exercises.push({
        exId: id,
        sets: main ? mainSets : smallSets,
        repMin: e.unit === 'sec' ? 15 : range[0],
        repMax: e.unit === 'sec' ? 30 : range[1],
        rir: gentle || bump ? '3 to 4' : '2 to 3',
        rest: main && profile.minutes >= 40 ? style.rest : 60,
        ...(reps[id] && { slow: true }),
      });
    }
    const cardio = profile.equipment.includes('treadmill') ? 'walk' : 'march';
    return {
      date: addDays(startDate, offset),
      title: `Full body ${type ? 'B' : 'A'}`,
      warmup: [
        { exId: cardio, target: '4 min' },
        { exId: 'arm-circles', target: '10 each way' },
        { exId: 'knee-circles', target: '10 each way' },
        { exId: 'air-squat', target: '10 reps' },
      ],
      exercises,
      finisher: [{ exId: cardio, target: `${walkMinutes} min`, ...(steady && { pace: 'steady' }) }],
      cooldown: [
        { exId: 'chest-stretch', target: '30 sec' },
        { exId: 'ham-stretch', target: '30 sec each side' },
        { exId: 'calf-stretch', target: '30 sec each side' },
        { exId: 'child-pose', target: '45 sec' },
      ],
    };
  });

  // Fit the longest day into your minutes: small moves first, then the walk, then main sets, then the arm move.
  const wanted = { sets: mainSets, walk: walkMinutes, extra: dropExtra };
  let days = build();
  const tooLong = () => Math.max(...days.map(estimateMinutes)) > profile.minutes + 5;
  const cuts = [
    () => smallSets > 1 && (smallSets = 1),
    () => walkMinutes > 12 && (walkMinutes -= 1),
    () => mainSets > 2 && (mainSets -= 1),
    () => walkMinutes > 8 && (walkMinutes -= 1),
    () => !dropExtra && (dropExtra = true),
  ];
  for (let i = 0; tooLong() && i < cuts.length;) { if (cuts[i]()) days = build(); else i++; }
  baseSets = mainSets;
  // A lighter week comes off the fitted week, so nothing grows in it.
  if (adapt?.deload && baseSets > 2) { mainSets = baseSets - 1; days = build(); }

  const plan = { id: `week-${weekIndex}`, weekIndex, startDate, mainSets, walkMinutes, generator: GENERATOR_VERSION, days };
  if (focus) plan.focus = focus;
  // What had to give so the workout fits, for the explanation on Train.
  plan.fit = { minutes: profile.minutes, small: smallSets < 2, walk: walkMinutes < wanted.walk, sets: baseSets < wanted.sets, extra: dropExtra && !wanted.extra };
  if (adapt) {
    // Easy walks on the first and last rest day, which spreads them out.
    const offsets = DAY_OFFSETS[profile.daysPerWeek];
    const rest = [1, 2, 3, 4, 5, 6].filter((n) => !offsets.includes(n));
    const chosen = profile.restWalks === false || !adapt.restWalks ? [] : [...new Set([rest[0], rest.at(-1)])].slice(0, adapt.restWalks);
    Object.assign(plan, { baseSets, adapt, walks: chosen.map((n) => ({ date: addDays(startDate, n), minutes: 20 })) });
  }
  return plan;
}
