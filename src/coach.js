// Turns the weekly rules (src/adapt.js) into changes you can accept, decline or undo. Pure functions.
// Steps up wait for your yes. Steps down that protect you apply at once, and you can undo them.
import { adherence, slotOf, swapOptions, closeMoves, addDays } from './generator.js';
import { liftingTrend } from './adapt.js';
import { weightTrend } from './trends.js';
import { byId } from './exercises.js';

export const OBJECTIVES = { fat: 'Lose fat', muscle: 'Build muscle', strength: 'Get stronger', cardio: 'Better endurance', general: 'General fitness', body: 'Change body composition', habit: 'Stay consistent' };

// Four-week blocks. Their reps and rests are STYLES in src/generator.js.
export const FOCUS = {
  base: { name: 'Foundation', text: 'Learn the moves and build a steady habit.' },
  muscle: { name: 'Muscle', text: 'Moderate weights and enough sets, close to your limit but not at it.' },
  strength: { name: 'Strength', text: 'Fewer reps with heavier weights and longer rests on the main lifts.' },
  cardio: { name: 'Endurance', text: 'Lighter weights, more reps, shorter rests, and the walk grows first.' },
};
const ORDER = {
  fat: ['muscle', 'cardio', 'strength'], muscle: ['muscle', 'strength', 'muscle'], strength: ['strength', 'muscle', 'strength'], cardio: ['cardio', 'muscle', 'cardio'],
  general: ['muscle', 'cardio', 'strength'], body: ['muscle', 'strength', 'cardio'], habit: ['base', 'muscle', 'cardio'],
};
const SECOND = { fat: 'cardio', body: 'muscle', general: 'cardio', habit: 'base' };
export const blockOf = (weekIndex) => Math.floor(weekIndex / 4);

// The focus the plan would like for this block. The third block of each round follows your second goal.
export function plannedFocus(profile, weekIndex) {
  const b = blockOf(weekIndex);
  if (b === 0) return 'base';
  const at = (b - 1) % 3;
  if (at === 2 && profile.objective2) return SECOND[profile.objective2] || profile.objective2;
  return ORDER[profile.objective]?.[at] || ORDER.general[at];
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function evidenceFor(data, today, previousPlan) {
  const out = [];
  const share = adherence(previousPlan, data.sessions);
  if (share !== null) out.push(`${Math.round(share * previousPlan.days.length)} of ${previousPlan.days.length} planned workouts done last week`);
  const lifting = liftingTrend(data.sessions, data.sets, today);
  if (lifting) out.push({ up: 'most lifts are going up', flat: 'lifts are holding steady', stalled: 'most lifts have not moved for about 3 weeks', down: 'more than half of your lifts dipped' }[lifting]);
  const w = weightTrend(data.body, today);
  if (w.perWeek !== null) out.push(`weight trend ${w.perWeek > 0 ? '+' : ''}${w.perWeek.toFixed(1)} lb a week`);
  const rough = data.daily.filter((d) => d.date > addDays(today, -7) && d.date <= today && (d.sore || (d.sleep != null && d.sleep <= 2) || (d.feel != null && d.feel <= 2))).length;
  if (rough) out.push(`${plural(rough, 'day')} of soreness, poor sleep or low energy last week`);
  return out;
}

// Top set per normal workout for one lift, oldest first.
function history(exId, data) {
  return data.sessions.filter((s) => s.status === 'done' && !s.lighter).sort((a, b) => a.startedAt - b.startedAt).map((s) => {
    const sets = data.sets.filter((x) => x.sessionId === s.id && x.exId === exId);
    return sets.length ? { session: s, sets, best: Math.max(...sets.map((x) => x.weight * (1 + (x.reps + (x.rir ?? 0)) / 30))), top: Math.max(...sets.map((x) => x.weight)) } : null;
  }).filter(Boolean);
}
const days = (a, b) => (new Date(b) - new Date(a)) / 864e5;

// Every change this week's rules ask for. `plan` is the week as the rules would build it.
export function proposeChanges({ profile, today, weekIndex, previousPlan, adapt, plan, data, log = [] }) {
  if (!previousPlan) return [];
  const list = [];
  const proof = evidenceFor(data, today, previousPlan);
  const nextWeek = addDays(plan.startDate, 7);
  // A step up you said no to is not offered again for two weeks.
  const refused = (key) => log.some((c) => c.key === key && ['declined', 'reversed'].includes(c.status) && c.weekIndex >= weekIndex - 2 && c.weekIndex < weekIndex);
  const add = (key, area, o) => {
    if (!o.auto && refused(key)) return;
    list.push({ key, area, auto: false, evidence: proof, review: `Checked on ${nextWeek}: workouts finished, how your lifts moved and how you felt.`, ...o });
  };

  const before = previousPlan.baseSets ?? previousPlan.mainSets ?? 2;
  const after = plan.baseSets ?? plan.mainSets;
  if (adapt.deload) {
    add('deload', 'recovery', { auto: true, what: 'A lighter week: fewer sets and about 10% less weight', why: adapt.reasons.find((r) => /lighter week/.test(r)) || 'Your body needs a break.', expect: 'You feel fresher and your lifts move again the week after.' });
  } else if (after > before && adapt.setsDelta > 0) {
    add('sets', 'volume', { what: `Main lifts go from ${before} to ${after} sets`, why: 'You finished most of last week, and nothing in your log says to hold back.', expect: 'A little more work for each muscle, which is what drives progress.' });
  } else if (after < before && weekIndex >= 2 && adapt.setsDelta < 0) {
    add('sets', 'volume', { auto: true, what: `Main lifts go from ${before} to ${after} sets`, why: adapt.reasons[0] || 'Last week asked too much.', expect: 'Workouts you can finish and recover from.' });
  }

  const walkBefore = previousPlan.walkMinutes ?? 8;
  if (plan.walkMinutes > walkBefore) add('walk', 'cardio', { what: `Treadmill walk goes from ${walkBefore} to ${plan.walkMinutes} minutes`, why: adapt.walkDelta > 1 ? 'Your weight has been flat, and easy walking is the gentlest way to change that.' : 'You finished most of last week, so the walk can grow slowly.', expect: 'Better endurance at the same easy effort.' });
  if (adapt.pace === 'steady' && previousPlan.adapt?.pace !== 'steady') add('pace', 'cardio', { what: 'The workout walk gets a little brisker', why: 'Your watch numbers are at or better than your own normal.', expect: 'Your heart works a bit harder, still at a pace where you can talk.' });
  if ((previousPlan.walks?.length || 0) > 0 && !adapt.restWalks && profile.restWalks !== false) add('restWalks', 'recovery', { auto: true, what: 'No rest-day walks this week', why: 'Your log shows you need more recovery.', expect: 'Real rest between workouts.' });

  const focus = plannedFocus(profile, weekIndex);
  const now = previousPlan.focus || 'base';
  // Offered once a block: in its first week, or the week after when that one had to be lighter.
  const asked = log.some((c) => c.key === 'focus' && c.weekIndex < weekIndex && blockOf(c.weekIndex) === blockOf(weekIndex));
  if (weekIndex >= 4 && weekIndex % 4 < 3 && !asked && focus !== now && !adapt.deload) {
    add('focus', 'block', { to: focus, what: `Start ${focus === 'cardio' ? 'an' : 'a'} ${FOCUS[focus].name.toLowerCase()} block for ${weekIndex % 4 ? `the next ${4 - (weekIndex % 4)}` : 4} weeks`, why: `${FOCUS[focus].text}${profile.objective ? ` It fits your goal: ${OBJECTIVES[profile.objective].toLowerCase()}.` : ''}`, evidence: [`${plural(blockOf(weekIndex) * 4, 'week')} since you started`, ...proof], expect: 'A new training stimulus without changing everything at once.', review: 'Checked at the end of the block.' });
  }

  // One lift at a time: discomfort first, then lifts that stopped moving or ran out of weight.
  const used = plan.days.flatMap((d) => d.exercises.map((x) => x.exId));
  let lifts = 0;
  for (const exId of [...new Set(used)]) {
    const h = history(exId, data);
    const recent = h.slice(-3).filter((x) => days(x.session.date, today) <= 28);
    const pains = recent.filter((x) => (x.session.pain?.[exId]?.level || 0) >= 2).length;
    const free = (id) => closeMoves(id, exId) && !history(id, data).slice(-3).some((x) => (x.session.pain?.[id]?.level || 0) >= 2);
    const other = swapOptions(exId, 'home', profile, used).find(free);
    // For a sore move it is enough that the replacement is not in the same workout.
    const together = plan.days.filter((d) => d.exercises.some((x) => x.exId === exId)).flatMap((d) => d.exercises.map((x) => x.exId));
    const gentler = swapOptions(exId, 'home', profile, together).find(free);
    const name = byId[exId].name;
    if (pains >= 2 && !gentler) {
      add(`swap:${exId}`, 'exercise', { auto: true, from: exId, to: null, untilWeek: weekIndex + 2, what: `${name} is left out for 2 weeks`, why: 'You reported discomfort on it more than once, and there is no similar move for your equipment and settings.', evidence: [`moderate or bad discomfort in ${pains} of your last ${plural(recent.length, 'workout')} with it`], expect: 'Time to settle. See a professional if the discomfort stays.', review: 'Checked in 2 weeks, or sooner if you undo it.' });
      continue;
    }
    if (pains >= 2) {
      add(`swap:${exId}`, 'exercise', { auto: true, from: exId, to: gentler, untilWeek: weekIndex + 8, what: `${name} is replaced by ${byId[gentler].name.toLowerCase()}`, why: 'You reported discomfort on it more than once. Working through pain is not worth it.', evidence: [`moderate or bad discomfort in ${pains} of your last ${plural(recent.length, 'workout')} with it`], expect: 'Training the same muscles without the discomfort. See a professional if it stays.', review: 'Checked in 8 weeks, or sooner if you undo it.' });
      continue;
    }
    if (pains || lifts || byId[exId].unit !== 'lb' || adapt.deload || h.length < 4) continue;
    const top = h.at(-1);
    const atMax = !byId[exId].machine && top.top >= profile.maxWeight && top.sets.filter((s) => s.weight >= profile.maxWeight).every((s) => s.reps >= 12);
    const best = (l) => Math.max(...l.map((x) => x.best));
    const stuck = days(h[0].session.date, top.session.date) >= 18 && days(top.session.date, today) <= 14 && best(h.slice(-3)) <= best(h.slice(0, -3)) * 1.01;
    if (atMax) {
      add(`reps:${exId}`, 'exercise', { from: exId, to: [12, 20], untilWeek: weekIndex + 4, what: `${name}: 12 to 20 reps, lowering for 3 seconds`, why: `You reached your heaviest dumbbells (${profile.maxWeight} lb), so reps and slower lowering make it harder instead.`, evidence: [`${top.top} lb for ${top.sets.map((s) => s.reps).join(', ')} reps last time`], expect: 'Progress continues without heavier weights.', review: 'Checked in 4 weeks.' });
      lifts++;
    } else if (stuck && other && slotOf(exId)) {
      add(`swap:${exId}`, 'exercise', { from: exId, to: other, untilWeek: (blockOf(weekIndex) + 1) * 4, what: `Try ${byId[other].name.toLowerCase()} instead of ${name.toLowerCase()} for this block`, why: 'This lift has not improved lately. A close variation often gets things moving, and your records for both are kept.', evidence: [`no better set in your last 3 of ${h.length} workouts with it`, `top weight ${top.top} lb`], expect: 'Fresh progress on the same muscles.', review: 'Checked at the end of this block.' });
      lifts++;
    }
  }
  return list;
}

export const isOn = (c) => c?.status === 'accepted';
// Changes from earlier weeks that still count this week.
export const stillActive = (log, weekIndex) => log.filter((c) => isOn(c) && c.untilWeek > weekIndex && c.weekIndex <= weekIndex);

// The rules after your answers. A change without a yes is left out.
export function applyAnswers(adapt, mine) {
  const by = Object.fromEntries(mine.map((c) => [c.key, c]));
  const out = { ...adapt };
  if (by.sets && !isOn(by.sets)) out.setsDelta = 0;
  if (adapt.setsDelta > 0 && !by.sets) out.setsDelta = 0; // held back after an earlier no
  if (by.deload && !isOn(by.deload)) { out.deload = false; out.rirBump = 0; out.lastDeload = null; }
  if (adapt.walkDelta > 0 && !isOn(by.walk)) out.walkDelta = 0;
  if (adapt.pace === 'steady' && by.pace && !isOn(by.pace)) out.pace = 'easy';
  if (by.restWalks && !isOn(by.restWalks)) out.restWalks = 2;
  return out;
}

export function planOptions({ log, mine, previousPlan, weekIndex }) {
  const focusChange = mine.find((c) => c.key === 'focus');
  const active = stillActive(log, weekIndex);
  return {
    focus: isOn(focusChange) ? focusChange.to : previousPlan?.focus || 'base',
    swaps: Object.fromEntries(active.filter((c) => c.key.startsWith('swap:')).map((c) => [c.from, c.to])),
    reps: Object.fromEntries(active.filter((c) => c.key.startsWith('reps:')).map((c) => [c.from, c.to])),
  };
}

// What happened in the week a change was used. Facts only.
export function outcome(change, plan, data) {
  if (!plan || !isOn(change)) return '';
  const end = addDays(plan.startDate, 6);
  const share = adherence(plan, data.sessions);
  const rough = data.daily.filter((d) => d.date >= plan.startDate && d.date <= end && (d.sore || (d.sleep != null && d.sleep <= 2) || (d.feel != null && d.feel <= 2))).length;
  const lifting = liftingTrend(data.sessions, data.sets, end);
  return `That week: ${Math.round(share * plan.days.length)} of ${plan.days.length} workouts done, ${rough ? plural(rough, 'rough recovery day') : 'no rough recovery days'}${lifting ? `, lifts ${{ up: 'going up', flat: 'steady', stalled: 'not moving', down: 'dipping' }[lifting]}` : ''}.`;
}
