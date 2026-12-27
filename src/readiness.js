// Today's recovery suggestion, from your own answers and your watch compared with your own normal. Pure.
// It only ever adds caution to readiness(): good watch numbers never overrule how you feel.
import { readiness } from './adapt.js';

const TEXT = {
  go: ['Go as planned', 'Train as planned. Stop any move that hurts.'],
  lighter: ['Go lighter', 'Do a bit less today and keep every set comfortable.'],
  recover: ['Recover today', 'Rest or take an easy walk. If you still want to train, go lighter.'],
};
const SHOULDER = 'Avoid pressing and raising moves that bring it back. If it lasts, see a professional.';

export function suggestion(day, signal) {
  const own = readiness(day);
  const you = [];
  if (day?.sleep != null && day.sleep <= 2) you.push(`You rated your sleep ${day.sleep} of 5.`);
  if (day?.feel != null && day.feel <= 2) you.push(`You rated how you feel ${day.feel} of 5.`);
  if (day?.sore) you.push('You said you are sore.');
  const tired = day?.fatigue >= 4;
  const flat = day?.energy != null && day.energy <= 2;
  if (tired) you.push(`You rated your fatigue ${day.fatigue} of 5.`);
  if (flat) you.push(`You rated your energy ${day.energy} of 5.`);
  if (day?.shoulder >= 2) you.push(`You reported ${day.shoulder === 3 ? 'bad' : 'moderate'} shoulder discomfort.`);
  const watch = signal?.flags?.map((t) => `${t[0].toUpperCase()}${t.slice(1)}.`) ?? [];

  let level = own?.level ?? null;
  if (signal?.level === 'strained' && level !== 'recover') level = 'lighter';
  if (level === 'go' && (tired || flat)) level = 'lighter';

  const missing = [];
  if (day?.sleep == null || day?.feel == null) missing.push('Answer how you feel and your sleep quality below.');
  if (!signal?.level) missing.push('Watch comparison needs about 5 weeks of watch data.');
  if (level === 'go') {
    if (!you.length) you.push('Your sleep, feel and soreness answers look fine.');
    if (signal?.level && !watch.length) watch.push('Watch numbers are close to your normal or better.');
  }
  return {
    level,
    title: level ? TEXT[level][0] : 'Not enough data yet',
    text: level ? TEXT[level][1] : '',
    you,
    watch,
    shoulder: day?.shoulder >= 2 ? SHOULDER : '',
    missing,
  };
}
