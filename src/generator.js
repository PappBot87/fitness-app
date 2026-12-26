// Builds each week's workouts from your settings and what you actually did.
// Pure functions: same inputs give the same plan, and everything runs on the phone.
import { byId } from './exercises.js';

export const GENERATOR_VERSION = 1;
export const DAY_OFFSETS = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 2, 4, 6], 5: [0, 1, 2, 4, 5] };

export const DEFAULT_PROFILE = {
  startDate: null, daysPerWeek: 4, minutes: 50,
  equipment: ['dumbbells', 'bench', 'incline', 'treadmill'],
  protect: [], step: 5, maxWeight: 90,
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

// Share of last week's planned workouts that were finished.
export function adherence(previousPlan, sessions) {
  if (!previousPlan) return null;
  const finished = new Set(sessions.filter((s) => s.status === 'done' && s.planId === previousPlan.id).map((s) => s.dayIndex));
  return finished.size / previousPlan.days.length;
}

export function generateWeek({ profile, weekIndex, previousPlan = null, sessions = [] }) {
  const done = adherence(previousPlan, sessions);
  const consistent = done !== null && done >= 0.75;
  const block = Math.floor(weekIndex / 4);
  const gentle = weekIndex < 2;
  // Sets only go up when the week before was mostly completed.
  const prevMain = previousPlan?.mainSets ?? 2;
  const mainSets = gentle ? 2 : consistent ? 3 : done !== null && done < 0.5 ? 2 : prevMain;
  const prevWalk = previousPlan?.walkMinutes ?? 8;
  const walkMinutes = weekIndex === 0 ? 8 : consistent ? Math.min(20, prevWalk + 1) : prevWalk;

  const startDate = addDays(profile.startDate, weekIndex * 7);
  const days = DAY_OFFSETS[profile.daysPerWeek].map((offset, dayIndex) => {
    const type = dayIndex % 2;
    const exercises = [];
    for (const [slot, pool] of SLOTS) {
      if (profile.minutes < 40 && slot === 'extra') continue;
      const id = pick(pool, profile, slot === 'extra' ? block * 2 + type : block + type);
      if (!id) continue;
      const e = byId[id];
      const main = slot !== 'extra' && slot !== 'core';
      exercises.push({
        exId: id,
        sets: main ? mainSets : 2,
        repMin: e.unit === 'sec' ? 15 : 8,
        repMax: e.unit === 'sec' ? 30 : 12,
        rir: gentle ? '3 to 4' : '2 to 3',
        rest: main ? 90 : 60,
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
      finisher: [{ exId: cardio, target: `${walkMinutes} min` }],
      cooldown: [
        { exId: 'chest-stretch', target: '30 sec' },
        { exId: 'ham-stretch', target: '30 sec each side' },
        { exId: 'calf-stretch', target: '30 sec each side' },
        { exId: 'child-pose', target: '45 sec' },
      ],
    };
  });

  return { id: `week-${weekIndex}`, weekIndex, startDate, mainSets, walkMinutes, generator: GENERATOR_VERSION, days };
}
