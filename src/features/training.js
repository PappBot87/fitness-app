// Home or gym, the recovery row on Today, cardio logging and "why this week".
import { byId } from '../exercises.js';
import { todayIso, placeDay, swapOptions, swapExercise } from '../generator.js';
import { readiness } from '../adapt.js';
import { healthSignal } from '../health.js';
import { suggestion } from '../readiness.js';
import { icon, segmented } from '../ui/parts.js';

const KINDS = { walk: 'Treadmill walk', run: 'Treadmill run', other: 'Other cardio' };
const EFFORTS = { easy: 'Easy', moderate: 'Moderate', hard: 'Hard' };

const todayRow = (ctx) => ctx.S.daily.find((d) => d.date === todayIso());

// ---------- cardio maths ----------
// Stored: distance in miles, speed in mph. The screen shows km and km/h unless you choose miles.
export const KM_PER_MILE = 1.609344;
export const toShown = (miles, unit) => (miles == null ? null : Math.round(miles * (unit === 'mph' ? 1 : KM_PER_MILE) * 100) / 100);
export const toStored = (shown, unit) => (shown == null ? null : Math.round((shown / (unit === 'mph' ? 1 : KM_PER_MILE)) * 10000) / 10000);

const has = (v) => typeof v === 'number' && Number.isFinite(v);
// Speed from the speed field, or from distance and time. null when neither was logged.
export const speedOf = (c) => (has(c.speed) && c.speed > 0 ? c.speed : has(c.distance) && c.distance > 0 && c.minutes > 0 ? (c.distance / c.minutes) * 60 : null);

// Same kind, same effort, and within 1 point of each other when both have an RPE.
export const comparable = (a, b) => a.kind === b.kind && a.effort === b.effort && !(has(a.rpe) && has(b.rpe) && Math.abs(a.rpe - b.rpe) > 1);

// Earlier sessions comparable with this one, newest first.
export const earlierLike = (rows, c) => rows
  .filter((o) => o.id !== c.id && comparable(o, c) && (o.date < c.date || (o.date === c.date && o.at < c.at)))
  .sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);

// What got better from `before` to `now`. A line is only there when both sessions have the numbers.
export function improvements(now, before) {
  const out = [];
  if (now.minutes - before.minutes >= 1) out.push(`${Math.round(now.minutes - before.minutes)} min longer`);
  const [a, b] = [speedOf(now), speedOf(before)];
  if (a && b && a > b * 1.02) out.push('faster');
  // A lower heart rate only counts when you did not also go slower.
  if (has(now.avgHr) && has(before.avgHr) && before.avgHr - now.avgHr >= 2 && !(a && b && a < b * 0.98)) out.push(`heart rate ${Math.round(before.avgHr - now.avgHr)} lower`);
  return out;
}

function placeRow(ctx) {
  const a = ctx.active();
  const place = (a ? a.place : ctx.profile().place) || 'home';
  return `<div id="training-place"><div class="r"><span class="s">Training at</span><div style="width:180px">${segmented('training.place', [['home', 'Home'], ['gym', 'Gym']], place, 'Place')}</div></div>
    ${place === 'gym' ? '<p class="s">Machines and cables are swapped in for the same kind of move.</p>' : ''}</div>`;
}

export function swapControl(ctx, session, ex) {
  if (ctx.S.sets.some((s) => s.sessionId === session.id && s.exId === ex.exId)) return '';
  const options = swapOptions(ex.exId, session.place, ctx.profile(), session.day.exercises.map((x) => x.exId));
  if (!options.length) return '';
  return `<details data-key="swap-${ex.exId}"><summary>Swap exercise</summary><div class="in" style="padding:0">${options.map((id) => `<button data-do="training.swap:${ex.exId}:${id}">${ctx.esc(byId[id].name)}</button>`).join('')}</div></details>`;
}

// A ticked treadmill finisher counts as easy cardio. The id is stable, so it is never counted twice.
export async function syncFinisher(ctx, session, checkId) {
  const [part, n] = checkId.split('-');
  const item = part === 'fin' && session.day.finisher[Number(n)];
  if (!item) return;
  const id = `cardio-${session.id}-fin-${n}`;
  if (!session.checks[checkId]) await ctx.del('cardio', id);
  else await ctx.put('cardio', { id, date: session.date, at: Date.now(), kind: item.exId === 'walk' ? 'walk' : 'other', minutes: parseInt(item.target, 10), effort: item.pace === 'steady' ? 'moderate' : 'easy', distance: null, avgHr: null, sessionId: session.id });
}

export default function setup(ctx) {
  let editing = null;
  let armed = null;

  ctx.addCard('week', 5, () => placeRow(ctx));

  // One row on Today. The questions themselves are on the Health screen.
  ctx.addCard('today', 15, () => {
    const d = todayRow(ctx);
    const r = suggestion(d, healthSignal(ctx.S.health, todayIso()));
    const chosen = d?.mode === 'lighter' ? 'You chose to go lighter today' : d?.mode === 'planned' ? 'You chose to go as planned' : '';
    const title = chosen || (r.level ? `Recovery: ${r.title.toLowerCase()}` : 'Recovery check');
    const sub = chosen ? (d.mode === 'lighter' && !ctx.active() ? '1 set less per main lift, about 10% less weight' : 'Tap to change') : r.level ? 'Tap to see why and choose' : 'How do you feel today?';
    return `<div class="c" id="training-recovery" style="padding-block:4px"><button class="item" data-do="go:health">${icon('heart-pulse', 22)}<span class="grow"><b>${title}</b><br><span class="s">${sub}</span></span>${icon('chevron-right', 20)}</button></div>`;
  });

  ctx.addCard('week', 10, () => {
    const plan = ctx.currentPlan();
    if (!plan?.adapt?.reasons?.length) return '';
    const f = plan.fit || {};
    const cut = [f.sets && 'fewer main sets', f.walk && 'a shorter walk', f.extra && 'no arm or step move', f.small && '1 set of each small move'].filter(Boolean);
    const reasons = cut.length ? [...plan.adapt.reasons, `To fit about ${f.minutes} minutes: ${cut.join(', ')}. More minutes in Settings give more.`] : plan.adapt.reasons;
    return `<div class="c"><h3>Why this week looks like this</h3><p class="s">Main lifts: ${plan.mainSets} sets. Treadmill: ${plan.walkMinutes} min.${plan.adapt.range ? ` Walking heart rate: about ${plan.adapt.range.join(' to ')}. Slow down if you cannot talk.` : ''}</p><ul class="s">${reasons.map((t) => `<li>${ctx.esc(t)}</li>`).join('')}</ul></div>`;
  });

  // Rest-day walks. A finished one is a normal cardio row with a stable id, so it counts once.
  const walkId = (plan, n) => `cardio-${plan.id}-rest-${n}`;
  const walkRow = (plan, w, n) => {
    const done = ctx.S.cardio.some((c) => c.id === walkId(plan, n));
    const rest = w.date === todayIso() && readiness(todayRow(ctx))?.level === 'recover';
    return `<div class="r"><span><b>${ctx.esc(ctx.prettyDate(w.date))}</b><br><span class="s">${ctx.esc(w.minutes)} min, easy pace</span></span>${w.date > todayIso() ? '' : `<button class="${done ? 'on' : ''}" aria-pressed="${done}" data-do="training.walk:${n}">${done ? 'Done' : 'Mark done'}</button>`}</div>${rest && !done ? '<p class="why">You need recovery today, so skip this walk. That is fine.</p>' : ''}`;
  };
  const walkCard = (all) => () => {
    const plan = ctx.currentPlan();
    const list = (plan?.walks || []).map((w, n) => [w, n]).filter(([w]) => all || w.date === todayIso());
    return list.length ? `<div class="c"><h3>${all ? 'Rest-day walks' : 'Easy walk today'}</h3>${list.map(([w, n]) => walkRow(plan, w, n)).join('')}<p class="s">You should be able to talk the whole time. Missing one never counts against you.</p></div>` : '';
  };
  ctx.addCard('today', 14, walkCard(false));
  ctx.addCard('week', 15, walkCard(true));

  const unit = () => (ctx.profile().speedUnit === 'mph' ? 'mph' : 'kmh');
  const LENGTH = { kmh: 'km', mph: 'mi' };
  const SPEED = { kmh: 'km/h', mph: 'mph' };
  const facts = (c, u) => [
    `${ctx.esc(c.minutes)} min`, EFFORTS[c.effort]?.toLowerCase(),
    c.distance != null && `${toShown(c.distance, u)} ${LENGTH[u]}`,
    c.speed != null && `${Math.round(toShown(c.speed, u) * 10) / 10} ${SPEED[u]}`,
    c.incline != null && `${ctx.esc(c.incline)}% incline`,
    c.rpe != null && `RPE ${ctx.esc(c.rpe)}`,
    c.avgHr != null && `heart rate ${ctx.esc(c.avgHr)}`,
    c.maxHr != null && `max ${ctx.esc(c.maxHr)}`,
    c.sessionId && 'from workout',
  ].filter(Boolean).join(', ');

  const history = (rows, c, u) => {
    const earlier = earlierLike(rows, c);
    if (!earlier.length) return '';
    const better = improvements(c, earlier[0]);
    return `${better.length ? `<p class="ok s">Since ${ctx.esc(ctx.prettyDate(earlier[0].date))}: ${better.join(', ')}.</p>` : ''}
      <details data-key="training-like-${ctx.esc(c.id)}"><summary class="s">Similar sessions (${earlier.length})</summary>${earlier.slice(0, 6).map((o) => `<p class="s">${ctx.esc(ctx.prettyDate(o.date))}: ${facts(o, u)}</p>`).join('')}</details>`;
  };

  const cardioCard = () => {
    const rows = [...ctx.S.cardio].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
    const row = rows.find((c) => c.id === editing);
    const u = unit();
    const options = (list, sel) => Object.entries(list).map(([v, l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${l}</option>`).join('');
    const num = (id, label, value, extra) => `<label class="f"><span>${label}</span><input type="text" inputmode="decimal" id="training-${id}" value="${ctx.esc(value ?? '')}" ${extra}></label>`;
    const list = rows.slice(0, 5).map((c) => `<div class="set training-entry"><p><b>${KINDS[c.kind] || KINDS.other}</b> <span class="s">${ctx.esc(ctx.prettyDate(c.date))}</span></p><p class="s">${facts(c, u)}</p>${history(rows, c, u)}
        <div class="chips"><button data-do="training.cardioEdit:${ctx.esc(c.id)}">Edit</button><button data-do="training.cardioDelete:${ctx.esc(c.id)}">${armed === c.id ? 'Tap again to delete' : 'Delete'}</button></div></div>`).join('');
    return `<div class="c" id="training-cardio"><h3>Cardio</h3>
      <details data-key="training-cardio" ${row ? 'open' : ''}><summary>${row ? 'Edit cardio' : 'Add cardio'}</summary><div class="in" style="padding:0">
      <label class="f"><span>Type</span><select id="training-kind">${options(KINDS, row?.kind ?? 'walk')}</select></label>
      ${num('minutes', 'Minutes', row?.minutes, 'min="1" max="600"')}
      <label class="f"><span>Effort</span><select id="training-effort">${options(EFFORTS, row?.effort ?? 'easy')}</select></label>
      <p class="s">Everything below is optional.</p>
      <label class="f"><span>Units</span><select id="training-unit" data-change="training.unit">${options({ kmh: 'km and km/h', mph: 'miles and mph' }, u)}</select></label>
      ${num('distance', `Distance (<span data-unit="length">${LENGTH[u]}</span>)`, toShown(row?.distance, u), 'min="0" step="0.1"')}
      ${num('speed', `Speed (<span data-unit="speed">${SPEED[u]}</span>)`, toShown(row?.speed, u), 'min="0" step="0.1"')}
      ${num('incline', 'Incline (%)', row?.incline, 'min="0" max="40" step="0.5"')}
      ${num('rpe', 'RPE, 1 to 10', row?.rpe, 'min="1" max="10"')}
      ${num('hr', 'Average heart rate', row?.avgHr, 'min="30" max="230"')}
      ${num('maxhr', 'Max heart rate', row?.maxHr, 'min="30" max="230"')}
      <button data-do="training.cardioSave">${row ? 'Save change' : 'Save cardio'}</button>
      ${row ? '<button class="link" data-do="training.cardioCancel">Stop editing</button>' : ''}</div></details>
      ${list || '<p class="s">No cardio saved yet. A ticked treadmill walk in a workout is added here.</p>'}</div>`;
  };
  ctx.addCard('week', 40, cardioCard);

  // Switching units rewrites what is typed, so a number never changes meaning.
  ctx.addChanges({
    async 'training.unit'(_, input) {
      const from = unit();
      const to = input.value === 'mph' ? 'mph' : 'kmh';
      for (const id of ['distance', 'speed']) {
        const field = document.getElementById(`training-${id}`);
        if (field.value === '') continue;
        // An untouched field is converted from the stored number, so switching back and forth does not drift.
        const stored = ctx.S.cardio.find((c) => c.id === editing)?.[id];
        const shown = Number(field.value);
        const same = stored != null && Math.abs(toShown(stored, from) - shown) < 0.001;
        field.value = toShown(same ? stored : toStored(shown, from), to);
      }
      for (const [name, list] of [['length', LENGTH], ['speed', SPEED]]) document.querySelector(`[data-unit="${name}"]`).textContent = list[to];
      await ctx.setKv('profile', { ...ctx.kv('profile'), speedUnit: to });
    },
  });

  const saveDaily = async (changes) => {
    const date = todayIso();
    await ctx.put('daily', { id: date, date, creatine: false, shake: false, sleep: null, feel: null, ...todayRow(ctx), ...changes });
    ctx.render();
  };
  const updateSession = async (changes) => {
    await ctx.put('sessions', { ...ctx.active(), ...changes });
    ctx.render();
  };

  ctx.addActions({
    'training.sleep': (v) => saveDaily({ sleep: Number(v) }),
    'training.feel': (v) => saveDaily({ feel: Number(v) }),
    'training.sore': (v) => saveDaily({ sore: v === 'yes' }),
    'training.mode': (v) => saveDaily({ mode: v }),

    async 'training.place'(place) {
      await ctx.setKv('profile', { ...ctx.kv('profile'), place });
      const a = ctx.active();
      if (!a) return ctx.render();
      const plan = ctx.S.plans.find((p) => p.id === a.planId);
      const keep = a.day.exercises.map((x) => x.exId).filter((id) => ctx.S.sets.some((s) => s.sessionId === a.id && s.exId === id));
      // Moves you swapped yourself stay swapped, for example away from one that hurt.
      const planned = (a.swaps || []).reduce((d, [from, to]) => (byId[to].machine ? d : swapExercise(d, from, to)), plan?.days[a.dayIndex] ?? a.day);
      const placed = placeDay(a.day, planned, place, ctx.profile(), { block: Math.floor((plan?.weekIndex ?? 0) / 4), type: a.dayIndex % 2 }, keep);
      // Swaps of gym machines only fit at the gym.
      const day = (a.swaps || []).reduce((d, [from, to]) => (keep.includes(from) || d.exercises.some((x) => x.exId === to) || (place !== 'gym' && byId[to].machine) ? d : swapExercise(d, from, to)), placed);
      await updateSession({ place, day });
      // Keep any saved treadmill minutes in step with the new walk or march.
      for (let n = 0; n < day.finisher.length; n++) if (ctx.active().checks[`fin-${n}`]) await syncFinisher(ctx, ctx.active(), `fin-${n}`);
    },
    async 'training.swap'(from, to) {
      const a = ctx.active();
      if (!a || ctx.S.sets.some((s) => s.sessionId === a.id && s.exId === from)) return;
      await updateSession({ day: swapExercise(a.day, from, to), swaps: [...(a.swaps || []), [from, to]] });
    },

    async 'training.walk'(n) {
      const plan = ctx.currentPlan();
      const w = plan.walks[Number(n)];
      const id = walkId(plan, n);
      if (ctx.S.cardio.some((c) => c.id === id)) await ctx.del('cardio', id);
      else await ctx.put('cardio', { id, date: w.date, at: Date.now(), kind: ctx.profile().equipment.includes('treadmill') ? 'walk' : 'other', minutes: w.minutes, effort: 'easy', distance: null, avgHr: null, sessionId: null });
      ctx.render();
    },

    async 'training.cardioSave'() {
      const value = (id) => document.getElementById(`training-${id}`).value;
      const optional = (id, lo, hi) => (value(id) === '' ? null : Number(value(id)) >= lo && Number(value(id)) <= hi ? Number(value(id)) : NaN);
      const u = value('unit');
      const top = u === 'mph' ? 1 : KM_PER_MILE;
      const minutes = Math.round(Number(value('minutes')));
      const shownDistance = optional('distance', 0, 500 * top);
      const shownSpeed = optional('speed', 0.1, 25 * top);
      const incline = optional('incline', 0, 40);
      const rpe = optional('rpe', 1, 10);
      const avgHr = optional('hr', 30, 230);
      const maxHr = optional('maxhr', 30, 230);
      const bad = !(minutes >= 1 && minutes <= 600) ? 'Enter minutes from 1 to 600.'
        : Number.isNaN(shownDistance) ? 'Check the distance.'
          : Number.isNaN(shownSpeed) ? 'Check the speed.'
            : Number.isNaN(incline) ? 'Check the incline (0 to 40).'
              : Number.isNaN(rpe) || (rpe !== null && !Number.isInteger(rpe)) ? 'RPE is a whole number from 1 to 10.'
                : Number.isNaN(avgHr) || Number.isNaN(maxHr) ? 'Check the heart rate (30 to 230).'
                  : avgHr !== null && maxHr !== null && maxHr < avgHr ? 'Max heart rate is below the average.' : '';
      if (bad) {
        // Say it next to the button so the typed values stay.
        const button = document.querySelector('[data-do="training.cardioSave"]');
        document.getElementById('training-error')?.remove();
        button.insertAdjacentHTML('beforebegin', `<p class="why" role="alert" id="training-error">${bad}</p>`);
        return;
      }
      const old = ctx.S.cardio.find((c) => c.id === editing);
      const now = Date.now();
      // An untouched field keeps its stored number, so rounding never creeps in on edit.
      const kept = (stored, shown) => (stored != null && toShown(stored, u) === shown ? stored : toStored(shown, u));
      const extra = { speed: kept(old?.speed, shownSpeed), incline, rpe, maxHr };
      for (const key of Object.keys(extra)) if (extra[key] === null && old?.[key] == null) delete extra[key];
      await ctx.put('cardio', { id: `cardio-${now}`, date: todayIso(), at: now, sessionId: null, ...old, kind: value('kind'), minutes, effort: value('effort'), distance: kept(old?.distance, shownDistance), avgHr, ...extra });
      editing = null;
      armed = null;
      document.querySelector('[data-key="training-cardio"]').open = false;
      ctx.render();
    },
    'training.cardioEdit'(id) {
      editing = id;
      armed = null;
      ctx.render();
      document.getElementById('training-cardio').scrollIntoView();
    },
    'training.cardioCancel'() {
      editing = null;
      document.querySelector('[data-key="training-cardio"]').open = false;
      ctx.render();
    },
    async 'training.cardioDelete'(id) {
      if (armed !== id) { armed = id; return ctx.render(); }
      await ctx.del('cardio', id);
      armed = null;
      if (editing === id) editing = null;
      ctx.render();
    },
  });
}
