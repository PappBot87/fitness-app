// Writes week one to WORKOUTS.md from the same generator the app uses.
import { writeFileSync } from 'node:fs';
import { generateWeek, DEFAULT_PROFILE } from '../src/generator.js';
import { byId } from '../src/exercises.js';

const plan = generateWeek({ profile: { ...DEFAULT_PROFILE, startDate: '2026-12-27' }, weekIndex: 0 });
const name = (id) => byId[id].name;
let out = `# Week 1 (paper backup)

Train from this if the app is not ready. The app builds later weeks itself.

**Stop and get medical help** for chest pain, dizziness, fainting or unusual shortness of breath.

**Finding your starting weight:** begin with a light pair. Do the set. If you could have done more
than 4 extra reps, go up 5 lb for the next set. Finish every set with 3 to 4 reps left.
No overhead pressing and no dips this week. Stop any move that hurts.
`;
for (const d of plan.days) {
  const day = new Date(`${d.date}T12:00:00Z`).toLocaleDateString('en-CA', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
  out += `\n## ${day}: ${d.title}\n\nWarm-up: ${d.warmup.map((i) => `${name(i.exId)} (${i.target})`).join(', ')}\n\n| Exercise | Sets x reps | Rest | Weight used |\n|---|---|---|---|\n`;
  for (const e of d.exercises) out += `| ${name(e.exId)} | ${e.sets} x ${e.repMin}-${e.repMax}${byId[e.exId].perSide ? ' each side' : ''} | ${e.rest} s | |\n`;
  out += `\nThen: ${d.finisher.map((i) => `${name(i.exId)}, ${i.target}`).join('')}, at a pace where you can talk.\n\nCooldown: ${d.cooldown.map((i) => `${name(i.exId)} (${i.target})`).join(', ')}\n`;
}
writeFileSync(new URL('../WORKOUTS.md', import.meta.url), out);
