// The active workout: one step at a time, one tap to log a set.
import { byId } from '../exercises.js';
import { swapOptions } from '../generator.js';
import { currentWeight, lastPerformance, lighterWeight, XP_PER_WORKOUT, XP_PER_SET } from '../progression.js';
import { secondsLeft, clock } from '../timer.js';
import { elapsedMs, pausedFor, idleGap, clockLong, durationText, warmupSets, setVolume, newRecords } from '../workout-math.js';
import { icon, esc, backHeader, segmented } from '../ui/parts.js';
import { openSheet, closeSheet, redrawSheet, sheetOpen } from '../ui/sheet.js';
import { media, poses, hasVideo } from './demo.js';
import { syncFinisher } from './training.js';

const ringClock = (s) => clock(s).padStart(5, '0');
const RIR = [['0', '0'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4+']];
const PAIN = [['0', 'None'], ['1', 'Mild'], ['2', 'Moderate'], ['3', 'Bad']];
export const HEALTH = '<p class="health"><b>Stop and get medical help</b> for chest pain, dizziness, fainting or unusual shortness of breath.</p>';
export const unitLabel = (e) => ({ sec: 'seconds', min: 'minutes' }[e.unit] || (e.perSide ? 'reps each side' : 'reps'));
export const convention = (e) => (e.unit === 'sec' ? 'Hold time' : e.unit === 'bw' ? 'Body weight' : e.machine ? 'Weight on the stack' : 'Weight per hand') + (e.perSide ? ', each side' : '');

export default function setup(ctx) {
  let edit = null; // the set open in the sheet: {key, weight, reps, rir}
  let just = ''; // the set saved a moment ago, for its tick animation
  let problem = '';
  let armed = '';
  const drafts = {};

  const a = () => ctx.active();
  const step = () => ctx.profile().step;
  const setsOf = (session, exId) => ctx.S.sets.filter((s) => s.sessionId === session.id && s.exId === exId).sort((x, y) => x.n - y.n);
  const rowsFor = (session, ex) => Math.max(1, ex.sets + (session.extra?.[ex.exId] || 0), ...setsOf(session, ex.exId).map((s) => s.n));
  const rules = (ex) => ({ repMin: ex.repMin, repMax: ex.repMax, step: step(), max: byId[ex.exId]?.machine ? 500 : ctx.profile().maxWeight, now: Date.now() });
  const parse = (key) => { const [sid, exId, n] = key.split('|'); const session = ctx.S.sessions.find((s) => s.id === sid); return { session, exId, n: Number(n), ex: session?.day.exercises.find((x) => x.exId === exId) }; };
  const patch = async (changes) => {
    const now = Date.now();
    const gap = idleGap(a(), ctx.S.sets, now);
    await ctx.db.put('sessions', { ...a(), ...(gap && { pausedMs: (a().pausedMs || 0) + gap, idle: true }), touchedAt: now, ...changes });
    await ctx.load();
  };

  const steps = (s) => ['warm', ...s.day.exercises.map((x) => x.exId), 'fin', 'cool'];
  const at = (s) => Math.min(s.step ?? 0, steps(s).length - 1);
  const partDone = (s, part, list) => list.filter((_, n) => s.checks[`${part}-${n}`]).length / list.length;
  const share = (s, id) => {
    if (id === 'warm') return partDone(s, 'warm', s.day.warmup);
    if (id === 'fin') return partDone(s, 'fin', s.day.finisher);
    if (id === 'cool') return partDone(s, 'cool', s.day.cooldown);
    const ex = s.day.exercises.find((x) => x.exId === id);
    return setsOf(s, id).length / rowsFor(s, ex);
  };
  const stepName = (s, id) => ({ warm: 'Warm-up', fin: 'Cardio', cool: 'Cooldown' }[id] || byId[id].name);

  // What a set starts with: the saved values, your unsaved change, the set before it, or the suggestion.
  function values(session, ex, n) {
    const key = `${session.id}|${ex.exId}|${n}`;
    const saved = ctx.S.sets.find((s) => s.id === key);
    if (saved) return { weight: saved.weight, reps: saved.reps, rir: saved.rir };
    if (drafts[key]) return drafts[key];
    const e = byId[ex.exId];
    const prev = ctx.S.sets.find((s) => s.id === `${session.id}|${ex.exId}|${n - 1}`);
    if (prev) {
      const pain = session.pain?.[ex.exId]?.level >= 2;
      const easy = !session.lighter && !pain && prev.rir !== null && prev.rir >= 4 && prev.reps >= ex.repMin && e.unit === 'lb';
      return { weight: easy ? Math.min(rules(ex).max, prev.weight + step()) : prev.weight, reps: prev.reps, rir: null, easy };
    }
    const w = currentWeight(ex.exId, ctx.S.sessions, ctx.S.sets, ctx.kv(`weight:${ex.exId}`), rules(ex), session.id);
    // A heavier weight starts at the bottom of the range. Otherwise it is last time's reps, kept inside this block's range.
    const before = w.last && Math.max(...w.last.sets.map((s) => s.weight));
    const lastReps = w.last?.sets[0]?.reps ?? ex.repMin;
    const reps = e.unit !== 'lb' ? lastReps : w.weight > before ? ex.repMin : Math.min(ex.repMax, Math.max(ex.repMin, lastReps));
    return { weight: w.weight === null ? '' : session.lighter ? lighterWeight(w.weight, step()) : w.weight, reps, rir: null };
  }
  const nextOpen = (session, ex) => { for (let n = 1; n <= rowsFor(session, ex); n++) if (!ctx.S.sets.some((s) => s.id === `${session.id}|${ex.exId}|${n}`)) return n; return null; };

  // ---------- screen ----------
  function setRow(s, ex, n, current) {
    const e = byId[ex.exId];
    const key = `${s.id}|${ex.exId}|${n}`;
    const saved = ctx.S.sets.some((x) => x.id === key);
    const v = values(s, ex, n);
    const now = n === current;
    const load = e.unit === 'lb' ? (v.weight === '' ? '–' : esc(v.weight)) : '–';
    const cell = (html, label) => `<button data-do="set.open:${key}" aria-label="${label}">${html}</button>`;
    return `<div class="table set-row ${now ? 'now' : saved ? 'saved' : 'todo'} ${just === key ? 'just' : ''}" data-set="${n}"><span>${n}</span>
      ${cell(now && e.unit === 'lb' ? `<span class="box">${load}</span>` : load, `Set ${n} weight: ${load}`)}${cell(esc(v.reps), `Set ${n} ${unitLabel(e)}: ${esc(v.reps)}`)}
      ${saved ? `<button data-do="set.open:${key}" aria-label="Set ${n} saved. Edit"><span class="done-dot">${icon('check', 16)}</span></button>` : now ? `<button data-do="set.log:${key}" aria-label="Log set ${n}"><span class="open-dot"></span></button>` : '<span></span>'}</div>`;
  }

  // Time shown on the clock. A long stretch without any tap does not count, also before the next tap.
  const clockMs = (s) => elapsedMs(s, Date.now()) - idleGap(s, ctx.S.sets, Date.now());

  function restBlock(s, ex) {
    const mine = setsOf(s, ex.exId);
    const last = mine.at(-1);
    const resting = s.restEndsAt && Date.now() - s.restEndsAt < 60000;
    const asking = last && last.rir === null;
    const more = '<button class="ext" data-do="rest:15">+15s</button>';
    const chips = asking ? `<div class="chips" role="group" aria-label="Reps left in the tank">${RIR.map(([v, l]) => `<button data-do="set.rir:${last.id}:${v}">${l}</button>`).join('')}</div>` : '';
    const words = '<span class="s">How many more reps could you have done?</span>';
    if (!resting) return asking ? `<div style="display:grid;gap:6px;text-align:center">${words}${chips}</div>` : '';
    const left = secondsLeft(s.restEndsAt);
    // The question sits beside the ring, so it is never hidden behind the main button.
    return `<div class="restrow ${asking ? 'ask' : ''}"><div class="ring ${left ? '' : 'over'}" id="ring" role="timer" aria-label="Rest timer"><svg viewBox="0 0 104 104" fill="none" stroke-width="6"><circle cx="52" cy="52" r="47" stroke="#4b3b5c"/><circle id="ring-arc" cx="52" cy="52" r="47" stroke="var(--violet)" stroke-linecap="round" pathLength="100" stroke-dasharray="100 100"/></svg><b>${ringClock(left)}</b><span>${left ? 'Rest' : 'Go'}</span></div>
      ${asking ? `<div class="question"><div class="r">${words}${more}</div>${chips}</div>` : more}</div>`;
  }

  function lift(s, ex) {
    const e = byId[ex.exId];
    const w = currentWeight(ex.exId, ctx.S.sessions, ctx.S.sets, ctx.kv(`weight:${ex.exId}`), rules(ex), s.id);
    const last = lastPerformance(ex.exId, ctx.S.sessions, ctx.S.sets, s.id);
    const text = (x) => `${e.unit === 'lb' ? `${esc(x.weight)} lb × ` : ''}${esc(x.reps)}${e.unit === 'sec' ? ' s' : ''}`;
    const current = nextOpen(s, ex);
    const v = current ? values(s, ex, current) : null;
    const hint = e.unit !== 'lb' ? '' : v?.easy ? 'That felt easy, so this set is one step heavier.' : w.weight === null ? 'First time: pick a weight you could lift about 15 times.'
      : s.lighter ? 'Lighter today, so about 10% less.' : w.why;
    const warm = setsOf(s, ex.exId).length ? [] : warmupSets(Number(v?.weight), step());
    const ticks = s.warmups?.[ex.exId] || [];
    const pain = s.pain?.[ex.exId]?.level || 0;
    return `<h1 style="margin-top:4px">${esc(e.name)}</h1><p class="s" style="margin-top:-6px;font-size:.97rem">${convention(e)}</p>
      <button class="media" data-do="demo:${e.id}" aria-label="View form for ${esc(e.name)}">${media(e)}${hasVideo(e) ? `<span class="playbtn">${icon('play', 20)}</span>` : ''}<span class="tag">View form ${icon('external-link', 17)}</span></button>
      <div><div class="table thead"><span>Set</span><span>${e.unit === 'lb' ? 'lb' : ''}</span><span>${e.unit === 'sec' ? 'Seconds' : 'Reps'}</span><span></span></div>
      <div class="sets" style="margin-top:6px">${Array.from({ length: rowsFor(s, ex) }, (_, i) => setRow(s, ex, i + 1, current)).join('')}</div></div>
      ${problem ? `<p class="why" role="alert">${esc(problem)}</p>` : ''}
      ${restBlock(s, ex)}
      ${pain >= 2 ? `<p class="health"><b>You reported ${pain === 3 ? 'bad' : 'moderate'} discomfort.</b> Stop this move, or swap it from the menu. Do not push through pain.</p>` : ''}
      <div class="s" style="display:grid;gap:3px">${last ? `<p>Last time, ${esc(ctx.prettyDate(last.session.date))}: ${last.sets.map(text).join(', ')}</p>` : ''}${hint ? `<p>${esc(hint)}</p>` : ''}<p>Aim for ${ex.repMin} to ${ex.repMax} ${unitLabel(e)}, ${esc(ex.rir)} left in the tank.${ex.slow ? ' Take 3 seconds to lower.' : ''}</p>${s.notes?.[ex.exId] ? `<p>Note: ${esc(s.notes[ex.exId])}</p>` : ''}</div>
      ${warm.length ? `<details data-key="warm-${ex.exId}"><summary>Warm-up sets</summary>${warm.map((x, n) => `<label class="tick"><span>${x.weight} lb × ${x.reps}</span><input type="checkbox" data-change="set.warm:${ex.exId}|${n}" ${ticks[n] ? 'checked' : ''}></label>`).join('')}<p class="s">These do not count as working sets.</p></details>` : ''}`;
  }

  function checklist(s, part, title, list) {
    const later = part === 'warm' ? HEALTH : '';
    return `<h1 style="margin-top:4px">${title}</h1>${s.lighter && part === 'warm' ? '<p class="why">Lighter workout: take it easy and stop well short of your limit.</p>' : ''}
      <div class="c" style="gap:0">${list.map((it, n) => { const e = byId[it.exId]; const id = `${part}-${n}`;
        return `<div class="r" style="${n ? 'border-top:1px solid var(--border);' : ''}min-height:64px"><button class="icon" style="width:58px;height:52px;border-radius:10px;overflow:hidden;position:relative;background:#1d1a24" data-do="demo:${e.id}" aria-label="View form for ${esc(e.name)}">${poses(e)}</button><label class="tick" style="flex:1"><span><b>${esc(e.name)}</b><br><span class="s">${esc(it.target)}${it.pace === 'steady' ? ', a little brisker. You can still talk.' : ''}</span></span><input type="checkbox" data-change="check:${id}" ${s.checks[id] ? 'checked' : ''}></label></div>`; }).join('')}</div>${later}`;
  }

  const music = () => ctx.slot('workout');
  function view() {
    const s = a();
    if (!s) return null;
    const list = steps(s);
    const i = at(s);
    const id = list[i];
    const ex = s.day.exercises.find((x) => x.exId === id);
    const logged = ctx.S.sets.some((x) => x.sessionId === s.id);
    const n = ex && nextOpen(s, ex);
    const next = list[i + 1];
    const button = s.pausedAt ? `<button class="go" data-do="workout.resume">${icon('play', 20)} Resume workout</button>`
      : n ? `<button class="go" data-do="set.log:${s.id}|${ex.exId}|${n}">Log set</button>`
        : next ? `<button class="go" data-do="workout.step:${i + 1}">Next: ${esc(stepName(s, next))}</button>`
          : `<button class="go" data-do="finish" ${logged ? '' : 'disabled'}>Finish workout</button>`;
    return `${backHeader(s.title, 'go:today', `<button class="icon" data-do="workout.menu" aria-label="Workout options">${icon('ellipsis-vertical', 25)}</button>`, 'p')}
      <div class="top"><div class="steps-bar">${list.map((x, k) => `<button class="${k === i ? 'on' : ''}" data-do="workout.step:${k}" aria-label="${esc(stepName(s, x))}" ${k === i ? 'aria-current="step"' : ''}><i style="--p:${Math.round(Math.min(1, share(s, x)) * 100)}%"></i></button>`).join('')}</div><span class="clock" id="elapsed">${clockLong(clockMs(s))}</span></div>
      <div class="in has-dock" id="workout-step" data-step="${id}">${s.pausedAt ? '<p class="health" role="status"><b>Paused.</b> The clock is stopped.</p>' : ''}
      ${ex ? lift(s, ex) : id === 'warm' ? checklist(s, 'warm', 'Warm-up', s.day.warmup) : id === 'fin' ? checklist(s, 'fin', 'Cardio', s.day.finisher) : checklist(s, 'cool', 'Cooldown', s.day.cooldown)}
      ${!next && !logged ? '<p class="s">Log at least one set to finish.</p>' : ''}${music()}</div><div class="dock">${button}</div>`;
  }

  // ---------- sheets ----------
  function setSheet() {
    const { ex, n, session } = parse(edit.key);
    const e = byId[ex.exId];
    const saved = ctx.S.sets.some((s) => s.id === edit.key);
    const stepper = (field, label, by) => `<div class="stepper"><button data-do="set.bump:${field}:${-by}" aria-label="Less ${label}">${icon('minus')}</button><label><input type="text" inputmode="decimal" maxlength="6" autocomplete="off" value="${esc(edit[field])}" data-sheet="${field}" aria-label="${label}">${label}</label><button data-do="set.bump:${field}:${by}" aria-label="More ${label}">${icon('plus')}</button></div>`;
    return `<h2>Set ${n}, ${esc(e.name)}</h2>
      ${e.unit === 'lb' ? stepper('weight', 'lb', step()) : ''}${stepper('reps', unitLabel(e), 1)}
      <p class="s">Reps left in the tank (optional)${edit.rir === null ? '' : `. That is RPE ${edit.rir >= 4 ? '6 or lower' : 10 - edit.rir}.`}</p><div class="chips" role="group" aria-label="Reps left in the tank">${RIR.map(([v, l]) => `<button class="${String(edit.rir) === v ? 'on' : ''}" aria-pressed="${String(edit.rir) === v}" data-do="set.pickRir:${v}">${l}</button>`).join('')}</div>
      <p class="why" id="set-problem" role="alert">${esc(problem)}</p>
      <button class="go" data-do="set.save">${saved ? 'Save change' : 'Log set'}</button>
      ${saved ? `<button class="link" data-do="set.delete">${armed === edit.key ? 'Tap again to delete this set' : 'Delete set'}</button>` : session.status === 'active' ? '<button class="link" data-do="set.keep">Keep these numbers for later</button>' : ''}`;
  }

  function menu() {
    const s = a();
    if (!s) return '';
    const id = steps(s)[at(s)];
    const ex = s.day.exercises.find((x) => x.exId === id);
    const row = (iconName, label, action, extra = '') => `<button class="item" data-do="${action}">${icon(iconName, 22)}<span class="grow">${label}</span>${extra}</button>`;
    const started = ex && setsOf(s, id).length > 0;
    const options = ex && !started ? swapOptions(id, s.place, ctx.profile(), s.day.exercises.map((x) => x.exId)) : [];
    const rows = ex && rowsFor(s, ex);
    const saved = ex && ctx.S.sets.some((x) => x.id === `${s.id}|${id}|${rows}`);
    return `<h2>Workout options</h2>${ex ? `<p class="s">${esc(byId[id].name)}</p>
      <label class="s">Note<textarea class="wide" maxlength="300" data-change="workout.note:${id}" placeholder="How it felt, bench setting, grip">${esc(s.notes?.[id] || '')}</textarea></label>
      <p class="s">Any discomfort on this move?</p>${segmented(`workout.pain:${id}`, PAIN, String(s.pain?.[id]?.level ?? ''), 'Discomfort')}
      <div>${options.length ? `<details data-key="swap"><summary><span style="display:flex;gap:14px">${icon('arrow-left-right', 22)}Swap exercise</span></summary><div style="display:grid;gap:8px">${options.map((o) => `<button data-do="workout.swap:${id}:${o}">${esc(byId[o].name)}</button>`).join('')}</div></details>` : started ? '<p class="s">You can swap a move until its first set is saved.</p>' : ''}
      ${row('plus', 'Add a set', `workout.extra:${id}:1`)}${rows > 1 && !saved ? row('minus', 'Remove last set', `workout.extra:${id}:-1`) : ''}
      ${row('history', 'Exercise history', `history:${id}`)}
      <label class="f"><span style="display:flex;gap:14px">${icon('timer', 22)}Rest between sets</span><select data-change="workout.restLength:${id}">${[30, 45, 60, 75, 90, 120, 150, 180, 240].map((v) => `<option value="${v}" ${v === ex.rest ? 'selected' : ''}>${v} s</option>`).join('')}</select></label></div>` : ''}
      <label class="f"><span style="display:flex;gap:14px">${icon('music', 22)}Sound when rest ends</span><input type="checkbox" data-change="workout.sound" ${ctx.profile().sound !== false ? 'checked' : ''}></label>
      <label class="f"><span style="display:flex;gap:14px">${icon('activity', 22)}Vibrate when rest ends</span><input type="checkbox" data-change="workout.haptic" ${ctx.profile().haptic !== false ? 'checked' : ''}></label>
      <p class="s">Where are you training?</p>${segmented('training.place', [['home', 'Home'], ['gym', 'Gym']], s.place || 'home', 'Place')}
      <div>${s.pausedAt ? row('play', 'Resume workout', 'workout.resume') : row('pause', 'Pause workout', 'workout.pause')}
      ${ctx.S.sets.some((x) => x.sessionId === s.id) ? row('check', 'Finish workout now', 'finish') : ''}
      ${row('trash-2', armed === 'discard' ? 'Tap again to delete this workout' : 'Cancel workout', 'discard')}</div>`;
  }

  const summary = (s, records) => () => {
    const mine = ctx.S.sets.filter((x) => x.sessionId === s.id);
    const volume = Math.round(mine.reduce((sum, x) => sum + setVolume(x, byId[x.exId]), 0));
    return `<div style="text-align:center;display:grid;gap:6px;justify-items:center;color:var(--violet)">${icon('trophy', 52)}<h2 style="color:var(--ink)">${esc(s.title)} done</h2><p class="s">Workout saved. You earned ${XP_PER_WORKOUT + mine.length * XP_PER_SET} XP.</p></div>
      <div class="stats"><div><b>${durationText(elapsedMs(s, s.finishedAt))}</b><span class="s">training</span></div><div><b>${mine.length}</b><span class="s">sets</span></div><div><b>${volume.toLocaleString('en-US')} lb</b><span class="s">total lifted</span></div><div><b>${records.length}</b><span class="s">${records.length === 1 ? 'personal best' : 'personal bests'}</span></div></div>
      ${s.idle ? '<p class="s">This workout was left open for a while. Time without any tap for over an hour is not counted.</p>' : ''}
      ${records.map((r) => `<p>${icon('star', 20).replace('class="i"', 'class="i" style="display:inline;vertical-align:-4px;color:var(--ok)"')} <b>${esc(byId[r.exId].name)}</b>: ${r.kind === 'weight' ? `${r.weight} lb, up from ${r.before} lb` : `${r.weight} lb for ${r.reps} reps, up from ${r.before}`}</p>`).join('')}
      <button class="go" data-do="sheet.close">Done</button>`;
  };

  const historySheet = (exId) => () => {
    const e = byId[exId];
    const done = ctx.S.sessions.filter((s) => s.status === 'done' && ctx.S.sets.some((x) => x.sessionId === s.id && x.exId === exId)).sort((x, y) => y.startedAt - x.startedAt);
    return `<h2>${esc(e.name)}</h2><p class="s">${convention(e)}</p>${done.length ? done.map((s) => `<div class="r" style="border-top:1px solid var(--border);padding-top:10px;align-items:flex-start"><span>${esc(ctx.prettyDate(s.date))}${s.lighter ? '<br><span class="s">Lighter day</span>' : ''}</span><span style="text-align:right" class="tn">${setsOf(s, exId).map((x) => `<button class="link tn" style="min-height:36px" data-do="set.open:${esc(x.id)}">${e.unit === 'lb' ? `${esc(x.weight)} lb × ` : ''}${esc(x.reps)}${e.unit === 'sec' ? ' s' : ''}${x.rir === null ? '' : `, ${x.rir === 4 ? '4+' : esc(x.rir)} left`}</button>`).join('<br>')}</span></div>`).join('') : '<p class="s">No finished workouts with this move yet.</p>'}
      <button data-do="sheet.close">Close</button>`;
  };

  // ---------- actions ----------
  async function store(key, v) {
    const { session, ex, n } = parse(key);
    const e = byId[ex.exId];
    problem = e.unit === 'lb' && (v.weight === '' || v.weight === null || !(Number(v.weight) >= 0)) ? 'Enter the weight first.' : !(Number(v.reps) > 0) ? 'Enter the reps first.' : Number(v.reps) > 999 ? 'Check the reps.' : '';
    if (problem) return false;
    const most = rules(ex).max;
    if (e.unit === 'lb' && Number(v.weight) > most && armed !== `heavy-${v.weight}`) {
      armed = `heavy-${v.weight}`;
      problem = `${v.weight} lb is above ${e.machine ? `${most} lb` : `your heaviest dumbbell (${most} lb)`}. Tap again to save it anyway.`;
      return false;
    }
    if (session.status === 'active') await (session.pausedAt ? ctx.actions['workout.resume']() : patch({}));
    const old = ctx.S.sets.find((s) => s.id === key);
    const target = { restPlanned: ex.rest, targetMin: ex.repMin, targetMax: ex.repMax };
    await ctx.db.put('sets', { ...target, ...old, id: key, sessionId: session.id, exId: ex.exId, n, weight: e.unit === 'lb' ? Number(v.weight) : 0, reps: Number(v.reps), rir: v.rir ?? null, at: old?.at || Date.now() });
    delete drafts[key];
    await ctx.load();
    if (!old && session.status === 'active') {
      just = key;
      if (ctx.profile().haptic !== false) navigator.vibrate?.(25);
      if (nextOpen(a(), ex) || steps(a()).indexOf(ex.exId) < a().day.exercises.length) await ctx.startRest(ex.rest);
    }
    return true;
  }
  const readSheet = () => { for (const el of document.querySelectorAll('[data-sheet]')) edit[el.dataset.sheet] = el.value === '' ? '' : Number(el.value); };

  ctx.addView('workout', view);
  ctx.addActions({
    async 'set.log'(key) {
      const { session, ex, n } = parse(key);
      const v = values(session, ex, n);
      if (byId[ex.exId].unit === 'lb' && v.weight === '') { edit = { key, ...v }; problem = ''; return openSheet(setSheet); }
      if (!await store(key, v)) { edit = { key, ...v }; return openSheet(setSheet); }
      ctx.render();
      just = '';
    },
    'set.open'(key) {
      const { session, ex, n } = parse(key);
      if (!ex) return;
      const v = values(session, ex, n);
      edit = { key, weight: v.weight, reps: v.reps, rir: v.rir ?? null };
      problem = ''; armed = '';
      openSheet(setSheet, () => { problem = ''; });
    },
    'set.bump'(field, by) { readSheet(); edit[field] = Math.max(0, (Number(edit[field]) || 0) + Number(by)); document.querySelector(`[data-sheet="${field}"]`).value = edit[field]; },
    'set.pickRir'(v) { readSheet(); edit.rir = edit.rir === Number(v) ? null : Number(v); redrawSheet(); },
    async 'set.save'() {
      readSheet();
      if (!await store(edit.key, edit)) return redrawSheet();
      closeSheet();
      ctx.render();
      just = '';
    },
    'set.keep'() { readSheet(); drafts[edit.key] = { weight: edit.weight, reps: edit.reps, rir: edit.rir }; closeSheet(); ctx.render(); },
    async 'set.delete'() {
      if (armed !== edit.key) { readSheet(); armed = edit.key; return redrawSheet(); }
      const { session, exId, n } = parse(edit.key);
      await ctx.db.del('sets', edit.key);
      // Close the gap so set numbers stay 1, 2, 3.
      for (const s of setsOf(session, exId).filter((x) => x.n > n)) { await ctx.db.del('sets', s.id); await ctx.db.put('sets', { ...s, id: `${session.id}|${exId}|${s.n - 1}`, n: s.n - 1 }); }
      await ctx.load();
      armed = '';
      closeSheet();
      ctx.render();
    },
    async 'set.rir'(key, v) { await ctx.put('sets', { ...ctx.S.sets.find((s) => s.id === key), rir: Number(v) }); ctx.render(); },
    async 'workout.step'(i) { problem = ''; await patch({ step: Number(i) }); ctx.render(true); },
    'workout.menu'() { armed = ''; openSheet(menu); },
    async 'workout.pain'(exId, level) { await patch({ pain: { ...a().pain, [exId]: { level: Number(level), at: Date.now() } } }); ctx.render(); },
    async 'workout.extra'(exId, by) { await patch({ extra: { ...a().extra, [exId]: (a().extra?.[exId] || 0) + Number(by) } }); ctx.render(); },
    async 'workout.swap'(from, to) { await ctx.actions['training.swap'](from, to); closeSheet(); ctx.render(true); },
    async 'workout.pause'() { await patch({ pausedAt: Date.now(), restLeft: secondsLeft(a().restEndsAt || 0) || null, restEndsAt: null }); ctx.stopRest(); closeSheet(); ctx.render(); },
    async 'workout.resume'() {
      const s = a();
      await patch({ pausedMs: pausedFor(s, Date.now()), pausedAt: null, restLeft: null });
      if (s.restLeft) await ctx.startRest(s.restLeft);
      closeSheet(); ctx.render();
    },
    history(exId) { openSheet(historySheet(exId)); },
    async finish() {
      await patch({});
      const s = a();
      const n = ctx.S.sets.filter((x) => x.sessionId === s.id).length;
      if (!n) return;
      const finishedAt = Date.now();
      await patch({ status: 'done', finishedAt, pausedMs: pausedFor(s, finishedAt), pausedAt: null, restEndsAt: null });
      const done = ctx.S.sessions.find((x) => x.id === s.id);
      ctx.endWorkout();
      closeSheet();
      await ctx.ensurePlan();
      ctx.go('today');
      openSheet(summary(done, newRecords(done, ctx.S.sessions, ctx.S.sets, byId)));
      if (ctx.profile().haptic !== false) navigator.vibrate?.([40, 60, 80]);
    },
    async discard() {
      if (armed !== 'discard') { armed = 'discard'; return redrawSheet(); }
      const s = a();
      for (const x of ctx.S.sets.filter((y) => y.sessionId === s.id)) await ctx.db.del('sets', x.id);
      for (const c of ctx.S.cardio.filter((y) => y.sessionId === s.id)) await ctx.db.del('cardio', c.id);
      await ctx.db.del('sessions', s.id);
      await ctx.load();
      armed = '';
      ctx.endWorkout();
      closeSheet();
      await ctx.ensurePlan();
      ctx.go('today');
    },
  });
  ctx.addChanges({
    async check(id, input) { await patch({ checks: { ...a().checks, [id]: input.checked } }); await syncFinisher(ctx, a(), id); ctx.render(); },
    async 'set.warm'(key, input) { const [exId, n] = key.split('|'); const list = [...(a().warmups?.[exId] || [])]; list[Number(n)] = input.checked; await patch({ warmups: { ...a().warmups, [exId]: Array.from(list, Boolean) } }); ctx.render(); },
    async 'workout.note'(exId, input) { await patch({ notes: { ...a().notes, [exId]: input.value.trim() } }); },
    async 'workout.restLength'(exId, input) { await patch({ day: { ...a().day, exercises: a().day.exercises.map((x) => (x.exId === exId ? { ...x, rest: Number(input.value) } : x)) } }); await ctx.setKv(`rest:${exId}`, Number(input.value)); },
    'workout.sound': (_, input) => ctx.setKv('profile', { ...ctx.kv('profile'), sound: input.checked }),
    'workout.haptic': (_, input) => ctx.setKv('profile', { ...ctx.kv('profile'), haptic: input.checked }),
  });

  // Updates the clock and ring in place, twice a second, only while the workout is on screen.
  ctx.addTick(() => {
    const s = a();
    const el = document.getElementById('elapsed');
    if (!s || !el) return;
    el.textContent = clockLong(clockMs(s));
    const ring = document.getElementById('ring');
    if (!ring) return;
    if (!s.restEndsAt || Date.now() - s.restEndsAt > 60000) { if (!sheetOpen()) ctx.render(); return; }
    const left = secondsLeft(s.restEndsAt);
    ring.classList.toggle('over', !left);
    ring.querySelector('b').textContent = ringClock(left);
    ring.querySelector('span').textContent = left ? 'Rest' : 'Go';
    const share = Math.max(0, Math.min(100, ((s.restEndsAt - Date.now()) / 1000 / (s.restTotal || 90)) * 100));
    document.getElementById('ring-arc').setAttribute('stroke-dasharray', `${share} 100`);
  });

  // Swipe sideways to move between exercises.
  let from = null;
  document.addEventListener('touchstart', (e) => { from = e.target.closest?.('#workout-step') && !e.target.closest('input,textarea,select') ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!from || !a()) return;
    const [dx, dy] = [e.changedTouches[0].clientX - from[0], e.changedTouches[0].clientY - from[1]];
    from = null;
    if (Math.abs(dx) < 80 || Math.abs(dy) > 50) return;
    const to = at(a()) + (dx < 0 ? 1 : -1);
    if (to >= 0 && to < steps(a()).length) ctx.run(() => ctx.actions['workout.step'](to));
  }, { passive: true });
}
