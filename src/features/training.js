// Home or gym, the daily recovery check, cardio logging and "why this week".
import { byId } from '../exercises.js';
import { todayIso, placeDay, swapOptions, swapExercise } from '../generator.js';
import { readiness } from '../adapt.js';

const KINDS = { walk: 'Treadmill walk', run: 'Treadmill run', other: 'Other cardio' };
const EFFORTS = { easy: 'Easy', moderate: 'Moderate', hard: 'Hard' };

const todayRow = (ctx) => ctx.S.daily.find((d) => d.date === todayIso());

export function placeChips(ctx) {
  const a = ctx.active();
  const place = (a ? a.place : ctx.profile().place) || 'home';
  const chip = (v, label) => `<button class="${place === v ? 'on' : ''}" aria-pressed="${place === v}" data-do="training.place:${v}">${label}</button>`;
  return `<div class="c"><h3>Where are you training?</h3><div class="chips">${chip('home', 'Home')}${chip('gym', 'Gym')}</div>
    <p class="s">${place === 'gym' ? 'Machines and cables are swapped in for the same kind of move.' : 'Uses your own equipment.'}${a ? ' Moves with saved sets stay as they are.' : ''}</p></div>`;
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

  ctx.addCard('today', 10, () => (ctx.active() ? '' : placeChips(ctx)));

  ctx.addCard('today', 15, () => {
    const d = todayRow(ctx);
    const r = readiness(d);
    const scale = (field, label) => `<p class="s">${label}</p><div class="chips" role="group" aria-label="${label}">${[1, 2, 3, 4, 5].map((v) => `<button class="${d?.[field] === v ? 'on' : ''}" aria-pressed="${d?.[field] === v}" data-do="training.${field}:${v}">${v}</button>`).join('')}</div>`;
    const sore = [['yes', 'Yes', true], ['no', 'No', false]].map(([v, l, b]) => `<button class="${d?.sore === b ? 'on' : ''}" aria-pressed="${d?.sore === b}" data-do="training.sore:${v}">${l}</button>`).join('');
    const mode = (v, label) => `<button class="${d?.mode === v ? 'on' : ''}" aria-pressed="${d?.mode === v}" data-do="training.mode:${v}">${label}</button>`;
    const after = d?.mode === 'lighter' ? (ctx.active() ? 'Your open workout is not changed.' : 'A workout you start today gets 1 set less per main lift and about 10% less weight.') : '';
    return `<div class="c" id="training-recovery"><details data-key="training-recovery"><summary>${r ? `Recovery check: ${r.title.toLowerCase()}` : 'Recovery check before you train'}</summary><div class="in" style="padding:0">
      ${scale('sleep', 'How did you sleep? 1 is bad, 5 is great.')}${scale('feel', 'How do you feel? 1 is bad, 5 is great.')}
      <p class="s">Are you sore?</p><div class="chips" role="group" aria-label="Are you sore?">${sore}</div>
      ${r ? `<p class="${r.level === 'go' ? 'ok' : 'why'}" role="status"><b>${r.title}.</b> ${r.text}</p><div class="chips">${mode('planned', 'Go as planned')}${mode('lighter', 'Go lighter')}</div>${after ? `<p class="s">${after}</p>` : ''}` : '<p class="s">Answer sleep and feel to get a suggestion.</p>'}</div></details></div>`;
  });

  ctx.addCard('week', 10, () => {
    const plan = ctx.currentPlan();
    if (!plan?.adapt?.reasons?.length) return '';
    return `<div class="c"><h3>Why this week looks like this</h3><p class="s">Main lifts: ${plan.mainSets} sets. Treadmill: ${plan.walkMinutes} min.${plan.adapt.range ? ` Walking heart rate: about ${plan.adapt.range.join(' to ')}. Slow down if you cannot talk.` : ''}</p><ul class="s">${plan.adapt.reasons.map((t) => `<li>${ctx.esc(t)}</li>`).join('')}</ul></div>`;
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

  const cardioCard = () => {
    const rows = [...ctx.S.cardio].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
    const row = rows.find((c) => c.id === editing);
    const options = (list, sel) => Object.entries(list).map(([v, l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${l}</option>`).join('');
    const num = (id, label, value, extra) => `<label class="f"><span>${label}</span><input type="number" inputmode="decimal" id="training-${id}" value="${ctx.esc(value)}" ${extra}></label>`;
    const list = rows.slice(0, 5).map((c) => {
      const bits = [`${ctx.esc(c.minutes)} min`, EFFORTS[c.effort]?.toLowerCase(), c.distance != null && `${ctx.esc(c.distance)} mi`, c.avgHr != null && `heart rate ${ctx.esc(c.avgHr)}`, c.sessionId && 'from workout'].filter(Boolean).join(', ');
      return `<div class="set training-entry"><p><b>${KINDS[c.kind] || KINDS.other}</b> <span class="s">${ctx.esc(ctx.prettyDate(c.date))}</span></p><p class="s">${bits}</p>
        <div class="chips"><button data-do="training.cardioEdit:${ctx.esc(c.id)}">Edit</button><button data-do="training.cardioDelete:${ctx.esc(c.id)}">${armed === c.id ? 'Tap again to delete' : 'Delete'}</button></div></div>`;
    }).join('');
    return `<div class="c" id="training-cardio"><h3>Cardio</h3>
      <details data-key="training-cardio" ${row ? 'open' : ''}><summary>${row ? 'Edit cardio' : 'Add cardio'}</summary><div class="in" style="padding:0">
      <label class="f"><span>Type</span><select id="training-kind">${options(KINDS, row?.kind ?? 'walk')}</select></label>
      ${num('minutes', 'Minutes', row?.minutes ?? '', 'min="1" max="600"')}
      <label class="f"><span>Effort</span><select id="training-effort">${options(EFFORTS, row?.effort ?? 'easy')}</select></label>
      ${num('distance', 'Miles (optional)', row?.distance ?? '', 'min="0" step="0.1"')}
      ${num('hr', 'Average heart rate (optional)', row?.avgHr ?? '', 'min="30" max="230"')}
      <button data-do="training.cardioSave">${row ? 'Save change' : 'Save cardio'}</button>
      ${row ? '<button class="link" data-do="training.cardioCancel">Stop editing</button>' : ''}</div></details>
      ${list || '<p class="s">No cardio saved yet. A ticked treadmill walk in a workout is added here.</p>'}</div>`;
  };
  ctx.addCard('today', 40, cardioCard);
  ctx.addCard('week', 40, cardioCard);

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
      const day = placeDay(a.day, plan?.days[a.dayIndex] ?? a.day, place, ctx.profile(), { block: Math.floor((plan?.weekIndex ?? 0) / 4), type: a.dayIndex % 2 }, keep);
      await updateSession({ place, day });
      // Keep any saved treadmill minutes in step with the new walk or march.
      for (let n = 0; n < day.finisher.length; n++) if (ctx.active().checks[`fin-${n}`]) await syncFinisher(ctx, ctx.active(), `fin-${n}`);
    },
    async 'training.swap'(from, to) {
      const a = ctx.active();
      if (!a || ctx.S.sets.some((s) => s.sessionId === a.id && s.exId === from)) return;
      await updateSession({ day: swapExercise(a.day, from, to) });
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
      const minutes = Math.round(Number(value('minutes')));
      const distance = optional('distance', 0, 500);
      const avgHr = optional('hr', 30, 230);
      const bad = !(minutes >= 1 && minutes <= 600) ? 'Enter minutes from 1 to 600.' : Number.isNaN(distance) ? 'Check the miles.' : Number.isNaN(avgHr) ? 'Check the heart rate (30 to 230).' : '';
      if (bad) {
        // Say it next to the button so the typed values stay.
        const button = document.querySelector('[data-do="training.cardioSave"]');
        document.getElementById('training-error')?.remove();
        button.insertAdjacentHTML('beforebegin', `<p class="why" role="alert" id="training-error">${bad}</p>`);
        return;
      }
      const old = ctx.S.cardio.find((c) => c.id === editing);
      const now = Date.now();
      await ctx.put('cardio', { id: `cardio-${now}`, date: todayIso(), at: now, sessionId: null, ...old, kind: value('kind'), minutes, effort: value('effort'), distance, avgHr });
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
