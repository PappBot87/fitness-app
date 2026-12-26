import { APP_VERSION } from './version.js';
import { openDb, STORES } from './db.js';
import { byId } from './exercises.js';
import { figure } from './figures.js';
import { beach } from './sky.js';
import { generateWeek, DEFAULT_PROFILE, todayIso, addDays, weekIndexFor, placeDay } from './generator.js';
import { adaptPlan, lightenDay } from './adapt.js';
import { currentWeight, lastPerformance, lighterWeight, xpTotal, levelFor, XP_PER_WORKOUT, XP_PER_SET } from './progression.js';
import { exportData, importData } from './backup.js';
import { secondsLeft, clock } from './timer.js';
import progress from './features/progress.js';
import training, { placeChips, swapControl, syncFinisher } from './features/training.js';
import meals from './features/meals.js';
import goals from './features/goals.js';
import music, { finishSignIn } from './features/music.js';

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const RIR = [['0', 'None'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4+']];

let db;
let S = {}; // in-memory copy of the database
let view = 'today';
let notice = '';
let drafts = {}; // unsaved values of set rows
let armed = null; // two-tap confirmation
let persisted = false;
let waitingWorker = null;
let wakeLock = null;
let audio = null;

const kv = (key) => S.kv.find((r) => r.key === key)?.value;
async function load() {
  const next = {};
  for (const s of STORES) next[s] = await db.all(s);
  S = next;
}
const profile = () => ({ ...DEFAULT_PROFILE, ...kv('profile') });
const active = () => S.sessions.find((s) => s.status === 'active');
const override = (exId) => kv(`weight:${exId}`);
// Gym machines are not limited by your heaviest dumbbell.
const rules = (ex) => ({ repMin: ex.repMin, repMax: ex.repMax, step: profile().step, max: byId[ex.exId]?.machine ? 500 : profile().maxWeight });
const lighterToday = () => S.daily.find((d) => d.date === todayIso())?.mode === 'lighter';
// A plan day as it would be done now: home or gym, and lighter if you chose that today.
function dayShown(plan, i, lighter) {
  const p = profile();
  const day = placeDay(plan.days[i], plan.days[i], p.place, p, { block: Math.floor(plan.weekIndex / 4), type: i % 2 });
  return lighter ? lightenDay(day) : day;
}

// ---------- plans ----------
async function ensurePlan() {
  const p = profile();
  if (!p.startDate) return null;
  const index = weekIndexFor(p.startDate, todayIso());
  let plan = S.plans.find((x) => x.id === `week-${index}`);
  if (!plan) {
    const previousPlan = S.plans.filter((x) => x.weekIndex < index).sort((a, b) => b.weekIndex - a.weekIndex)[0] || null;
    const adapt = adaptPlan({
      profile: p, today: todayIso(), weekIndex: index, previousPlan, sessions: S.sessions, sets: S.sets, body: S.body,
      food: S.food, cardio: S.cardio, daily: S.daily, health: S.health, nutrition: kv('nutrition'), goals: kv('goals'),
    });
    plan = generateWeek({ profile: p, weekIndex: index, previousPlan, sessions: S.sessions, adapt });
    await db.put('plans', plan);
    await load();
  }
  return plan;
}
const currentPlan = () => S.plans.find((x) => x.id === `week-${weekIndexFor(profile().startDate, todayIso())}`);
const sessionFor = (plan, i) => S.sessions.find((s) => s.planId === plan.id && s.dayIndex === i);
const nextDayIndex = (plan) => {
  const open = plan.days.map((d, i) => i).filter((i) => sessionFor(plan, i)?.status !== 'done');
  return open.find((i) => plan.days[i].date >= todayIso()) ?? open[0] ?? null;
};

// ---------- feature modules ----------
// Each module gets this object once and adds cards to pages, plus its own actions.
// See docs/DATA.md for the contract.
const slots = { today: [], week: [], food: [], progress: [], settings: [], workout: [] };
const slot = (page, from = 0, to = 99) => slots[page].filter((x) => x.order >= from && x.order <= to).sort((a, b) => a.order - b.order).map((x) => x.html()).join('');
export const ctx = {
  get S() { return S; },
  get db() { return db; },
  kv,
  esc,
  profile,
  active,
  currentPlan: () => currentPlan(),
  prettyDate: (iso) => prettyDate(iso),
  load,
  render: (top) => render(top),
  notify(text) { notice = text; },
  async put(store, row) { await db.put(store, row); await load(); },
  async del(store, id) { await db.del(store, id); await load(); },
  async setKv(key, value) { await db.put('kv', { key, value }); await load(); },
  addCard(page, order, html) { slots[page].push({ order, html }); },
  addActions(map) { Object.assign(actions, map); },
  addChanges(map) { Object.assign(changes, map); },
};

// ---------- pieces ----------
const prettyDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
// A clip at assets/clips/<exercise id>.mp4 replaces the drawing once the exercise has clip: true.
const picture = (e) => (e.img
  ? `<div class="demo"><img src="assets/ex/${e.img}-relaxation.svg" alt="${esc(e.name)}, first position"><img src="assets/ex/${e.img}-tension.svg" alt="${esc(e.name)}, second position"></div>`
  : `<div class="demo" role="img" aria-label="${esc(e.name)} drawing">${figure(e.art, 0)}${figure(e.art, 1)}</div>`);
const demo = (e) => (e.clip
  ? `<div class="demo clip"><video src="assets/clips/${e.id}.mp4" data-clip="${e.id}" autoplay loop muted playsinline aria-label="${esc(e.name)} demo"></video></div>`
  : picture(e));
// A clip that can't play goes back to the drawing.
document.addEventListener('error', (ev) => {
  const id = ev.target.dataset?.clip;
  if (id) ev.target.parentElement.outerHTML = picture(byId[id]);
}, true);
const cues = (e) => `<ul class="s">${e.cues.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`;
const howTo = (e, key) => `<details data-key="${key}"><summary>How to do it</summary>${demo(e)}${cues(e)}</details>`;
const health = '<p class="health"><b>Stop and get medical help</b> for chest pain, dizziness, fainting or unusual shortness of breath.</p>';
const unitLabel = (e) => ({ sec: 'seconds', min: 'minutes' }[e.unit] || (e.perSide ? 'reps each side' : 'reps'));
const target = (ex) => `${ex.sets} ${ex.sets === 1 ? 'set' : 'sets'} of ${ex.repMin}–${ex.repMax} ${unitLabel(byId[ex.exId])}`;
const setText = (e, s) => `${e.unit === 'lb' ? `${esc(s.weight)} lb × ` : ''}${esc(s.reps)}${e.unit === 'sec' ? ' s' : ''}`;
const levelCard = () => {
  const l = levelFor(xpTotal(S.sessions, S.sets));
  return `<div><div class="r"><h2>Level ${l.level}</h2><span class="s">${l.into} / ${l.size} XP</span></div><div class="bar"><i style="width:${(l.into / l.size) * 100}%"></i></div></div>`;
};

function dayCard(plan, i, open) {
  const s = sessionFor(plan, i);
  const a = active();
  const lighter = open && !s && lighterToday();
  const d = s ? s.day : dayShown(plan, i, lighter);
  const status = s?.status === 'done' ? '<b class="ok">Done</b>' : s ? '<b class="why">In progress</b>' : d.date === todayIso() ? '<b class="why">Today</b>' : '';
  const button = s?.status === 'done' ? ''
    : s ? '<button class="go" data-do="go:workout">Resume workout</button>'
      : a ? '<p class="s">Finish your open workout to start another.</p>'
        : `<button class="go" data-do="start:${i}">Start workout</button>`;
  const list = d.exercises.map((ex) => `<details data-key="${plan.id}-${i}-${ex.exId}"><summary>${esc(byId[ex.exId].name)}</summary><p class="s">${target(ex)}</p>${demo(byId[ex.exId])}${cues(byId[ex.exId])}</details>`).join('');
  return `<div class="c"><div class="r"><h3>${esc(prettyDate(d.date))} · ${esc(d.title)}</h3>${status}</div>
    <p class="s">${d.exercises.length} exercises, warm-up, ${esc(d.finisher[0].target)} ${d.finisher[0].pace === 'steady' ? 'brisk' : 'easy'} ${d.finisher[0].exId === 'march' ? 'march' : 'walk'} and cooldown</p>${lighter ? '<p class="why">Lighter version, as you chose today.</p>' : ''}${button}
    ${open ? list : `<details data-key="${plan.id}-${i}"><summary>See exercises</summary><div>${list}</div></details>`}</div>`;
}

// ---------- views ----------
const views = {
  setup() {
    return `<div class="hero">${beach()}</div><div class="in"><h1>Set up your trainer</h1>
    <p class="s">Everything you enter stays on this phone.</p>${profileForm()}
    <button class="go" data-do="saveProfile">Create my plan</button>
    <label class="btn">Restore from a backup<input type="file" accept="application/json,.json" data-change="import" hidden></label>${health}</div>`;
  },
  today() {
    const plan = currentPlan();
    const a = active();
    const i = a ? null : nextDayIndex(plan);
    const card = a ? `<div class="c"><h3>${esc(a.title)} is in progress</h3><button class="go" data-do="go:workout">Resume workout</button></div>`
      : i === null ? '<div class="c"><h3>Week complete</h3><p class="s">Every workout this week is done. Your next week appears on its first day.</p></div>'
        : `<h3>${plan.days[i].date === todayIso() ? "Today's workout" : plan.days[i].date < todayIso() ? 'Catch up' : 'Next workout'}</h3>${dayCard(plan, i, true)}`;
    return `<div class="hero">${beach()}</div><div class="in">${updateCard()}${levelCard()}${slot('today', 0, 15)}${card}${slot('today', 16)}${health}</div>`;
  },
  week() {
    const plan = currentPlan();
    return `<div class="in"><h1>Week ${plan.weekIndex + 1}</h1><p class="s">${esc(prettyDate(plan.startDate))} to ${esc(prettyDate(addDays(plan.startDate, 6)))}</p>${slot('week')}${plan.days.map((d, i) => dayCard(plan, i, false)).join('')}</div>`;
  },
  food() {
    return `<div class="in"><h1>Food</h1>${slot('food')}</div>`;
  },
  workout() {
    const a = active();
    if (!a) return views.today();
    const logged = S.sets.filter((s) => s.sessionId === a.id).length;
    const block = (title, items, key) => `<h2>${title}</h2><div class="c">${items.map((it, n) => {
      const e = byId[it.exId];
      const id = `${key}-${n}`;
      return `<div><label class="tick"><span><b>${esc(e.name)}</b> <span class="s">${esc(it.target)}${it.pace === 'steady' ? ', a little brisker. You can still talk.' : ''}</span></span><input type="checkbox" data-change="check:${id}" ${a.checks[id] ? 'checked' : ''}></label>${howTo(e, `w-${id}`)}</div>`;
    }).join('')}</div>`;
    return `<div class="in"><h1>${esc(a.title)}</h1>${health}${a.lighter ? '<p class="why">Lighter workout: take it easy and stop well short of your limit.</p>' : ''}${slot('workout')}${placeChips(ctx)}${block('Warm-up', a.day.warmup, 'warm')}
      <h2>Lifts</h2>${a.day.exercises.map((ex) => exerciseCard(a, ex)).join('')}
      ${block('Treadmill', a.day.finisher, 'fin')}${block('Cooldown', a.day.cooldown, 'cool')}
      <button class="go" data-do="finish" ${logged ? '' : 'disabled'}>Finish workout</button>
      ${logged ? '' : '<p class="s">Save at least one set to finish.</p>'}
      <button class="link" data-do="discard">${armed === 'discard' ? 'Tap again to delete this workout' : 'Cancel workout'}</button></div>`;
  },
  progress() {
    const done = S.sessions.filter((s) => s.status === 'done').sort((a, b) => b.startedAt - a.startedAt);
    const ids = [...new Set(S.sets.map((s) => s.exId))].filter((id) => byId[id]?.unit === 'lb');
    const weights = ids.map((id) => {
      const w = currentWeight(id, S.sessions, S.sets, override(id), rules({ exId: id, repMin: 8, repMax: 12 }));
      return `<label class="f"><span>${esc(byId[id].name)}</span><span><input type="number" inputmode="decimal" min="0" max="500" value="${esc(w.weight)}" data-change="weight:${id}"> lb</span></label>`;
    }).join('');
    return `<div class="in"><h1>Progress</h1>${levelCard()}${slot('progress')}
      <h2>Next working weights</h2><div class="c">${weights || '<p class="s">Not enough data yet. Save some sets first.</p>'}</div>
      <h2>Past workouts</h2>${done.length ? done.map((s) => {
        const rows = s.day.exercises.map((ex) => {
          const mine = S.sets.filter((x) => x.sessionId === s.id && x.exId === ex.exId).sort((a, b) => a.n - b.n);
          return mine.length ? `<p><b>${esc(byId[ex.exId].name)}</b></p>${mine.map((x) => setRow(s, ex, x.n, true)).join('')}` : '';
        }).join('');
        return `<div class="c"><h3>${esc(prettyDate(s.date))} · ${esc(s.title)}</h3><details data-key="h-${s.id}"><summary>View and edit sets</summary>${rows}</details></div>`;
      }).join('') : '<div class="c"><p class="s">No finished workouts yet.</p></div>'}</div>`;
  },
  settings() {
    return `<div class="in"><h1>Settings</h1>${updateCard()}
      <h2>Training</h2>${profileForm()}<button class="go" data-do="saveProfile">Save settings</button>
      <p class="s">A week you have already started stays as it is. Changes apply from your next new week.</p>
      ${slot('settings')}
      <h2>Backup</h2><div class="c"><p class="s">Your data lives only on this phone. Export a copy now and then.</p>
      <button data-do="export">Export backup file</button>
      <label class="btn">Import backup file<input type="file" accept="application/json,.json" data-change="import" hidden></label></div>
      <h2>About</h2><div class="c"><p>Version ${APP_VERSION}</p>
      <p class="s">Storage: ${persisted ? 'protected from automatic clearing' : 'not yet protected. Installing the app to your home screen helps.'}</p>
      <p class="s">Watch not connected yet.</p>
      <p class="s">Exercise illustrations: <a class="link" href="https://github.com/everkinetic/data">Everkinetic</a> by Greg Priday, <a class="link" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>, unchanged. Stick drawings made for this app. Fonts: Righteous and Figtree, SIL Open Font License.</p></div></div>`;
  },
};

function updateCard() {
  return waitingWorker && !active() ? '<div class="c"><b>An update is ready</b><button data-do="update">Update now</button></div>' : '';
}

function profileForm() {
  const p = profile();
  const start = p.startDate || (new Date().getHours() >= 17 ? addDays(todayIso(), 1) : todayIso());
  const opts = (list, sel) => list.map((v) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${v}</option>`).join('');
  const check = (name, value, label, on) => `<label class="f"><span>${label}</span><input type="checkbox" name="${name}" value="${value}" ${on ? 'checked' : ''}></label>`;
  return `<form id="profile" class="c" onsubmit="return false">
    <label class="f"><span>Workouts per week</span><select name="daysPerWeek">${opts([2, 3, 4, 5], p.daysPerWeek)}</select></label>
    <label class="f"><span>Minutes per workout</span><select name="minutes">${opts([30, 40, 50, 60], p.minutes)}</select></label>
    <label class="f"><span>First workout date</span><input type="date" name="startDate" value="${esc(start)}" ${p.startDate ? 'disabled' : ''}></label>
    <h3>Equipment</h3>${[['dumbbells', 'Dumbbells'], ['bench', 'Bench'], ['incline', 'Bench inclines'], ['treadmill', 'Treadmill']].map(([v, l]) => check('equipment', v, l, p.equipment.includes(v))).join('')}
    <label class="f"><span>Heaviest dumbbell (lb)</span><input type="number" name="maxWeight" inputmode="numeric" min="5" max="200" value="${esc(p.maxWeight)}"></label>
    <label class="f"><span>Smallest weight jump (lb)</span><select name="step">${opts([2.5, 5, 10], p.step)}</select></label>
    ${check('restWalks', 'yes', 'Easy walks on 2 rest days (from week 2)', p.restWalks !== false)}
    <h3>Go easy on</h3>${['shoulder', 'knee', 'lower back'].map((v) => check('protect', v, v[0].toUpperCase() + v.slice(1), p.protect.includes(v))).join('')}
    <p class="s">Ticked areas remove the moves that stress them most. This is not medical advice.</p></form>`;
}

function draftFor(session, ex, n) {
  const key = `${session.id}|${ex.exId}|${n}`;
  if (drafts[key]) return drafts[key];
  const saved = S.sets.find((s) => s.id === key);
  if (saved) return { weight: saved.weight, reps: saved.reps, rir: saved.rir };
  const prev = S.sets.find((s) => s.id === `${session.id}|${ex.exId}|${n - 1}`);
  if (prev) {
    const easy = !session.lighter && prev.rir >= 4 && prev.reps >= ex.repMin && byId[ex.exId].unit === 'lb';
    return { weight: easy ? Math.min(rules(ex).max, prev.weight + profile().step) : prev.weight, reps: prev.reps, rir: null, easy };
  }
  const w = currentWeight(ex.exId, S.sessions, S.sets, override(ex.exId), rules(ex), session.id);
  return { weight: w.weight === null ? '' : session.lighter ? lighterWeight(w.weight, profile().step) : w.weight, reps: w.last?.sets[0]?.reps ?? ex.repMin, rir: null };
}

function setRow(session, ex, n, history = false) {
  const e = byId[ex.exId];
  const key = `${session.id}|${ex.exId}|${n}`;
  const saved = S.sets.find((s) => s.id === key);
  const d = draftFor(session, ex, n);
  const stepper = (field, label, by) => `<div class="step"><button data-do="bump:${key}:${field}:${-by}" aria-label="Less ${label}">−</button><label>${label}<input type="number" inputmode="decimal" min="0" value="${esc(d[field])}" data-input="${key}:${field}"></label><button data-do="bump:${key}:${field}:${by}" aria-label="More ${label}">+</button></div>`;
  const changed = saved && drafts[key];
  return `<div class="set ${saved && !changed ? 'done' : ''}"><div class="r"><b>Set ${n}</b>${saved && !changed ? '<span class="ok">Saved</span>' : ''}</div>
    ${d.easy && !saved ? '<p class="why">That felt easy, so this is one step heavier.</p>' : ''}
    <div class="steps">${e.unit === 'lb' ? stepper('weight', 'lb', profile().step) : ''}${stepper('reps', unitLabel(e), 1)}</div>
    <p class="s">Reps left in the tank</p><div class="chips" role="group" aria-label="Reps left in the tank">${RIR.map(([v, l]) => `<button class="${String(d.rir) === v ? 'on' : ''}" aria-pressed="${String(d.rir) === v}" data-do="rir:${key}:${v}">${l}</button>`).join('')}</div>
    <button data-do="save:${key}">${saved ? (history ? 'Save change' : 'Update set') : 'Save set'}</button></div>`;
}

function exerciseCard(a, ex) {
  const e = byId[ex.exId];
  const last = lastPerformance(ex.exId, S.sessions, S.sets, a.id);
  const w = currentWeight(ex.exId, S.sessions, S.sets, override(ex.exId), rules(ex), a.id);
  const lastText = last ? `Last time (${esc(prettyDate(last.session.date))}): ${last.sets.map((s) => setText(e, s)).join(', ')}` : 'First time doing this one.';
  const hint = e.unit !== 'lb' ? '' : w.weight === null ? 'Start light: a weight you could lift about 15 times. Go up only if it feels easy.' : a.lighter ? `Suggested: ${lighterWeight(w.weight, profile().step)} lb. Lighter today, so about 10% less.` : `Suggested: ${w.weight} lb. ${w.why}`;
  const mine = S.sets.filter((s) => s.sessionId === a.id && s.exId === ex.exId);
  const rows = Math.max(ex.sets, ...mine.map((s) => s.n));
  return `<div class="c" id="ex-${ex.exId}"><h3>${esc(e.name)}</h3><p class="s">${target(ex)}, stop with ${esc(ex.rir)} left. Rest ${ex.rest} s.</p>
    <p class="s">${lastText}</p>${hint ? `<p class="why">${esc(hint)}</p>` : ''}${howTo(e, `w-${ex.exId}`)}${swapControl(ctx, a, ex)}
    ${Array.from({ length: rows }, (_, i) => setRow(a, ex, i + 1)).join('')}</div>`;
}

// ---------- rendering ----------
let shownDay = '';
function render(top = false) {
  shownDay = todayIso();
  const open = new Set([...document.querySelectorAll('details[open]')].map((d) => d.dataset.key));
  const ready = Boolean(profile().startDate);
  const name = ready ? view : 'setup';
  const y = scrollY;
  $('view').innerHTML = (notice ? `<div class="in"><p class="health" role="status">${esc(notice)}</p></div>` : '') + views[name]();
  document.querySelectorAll('details').forEach((d) => { if (open.has(d.dataset.key)) d.open = true; });
  $('nav').hidden = !ready;
  const tabs = [['today', 'Today'], ['week', 'Week'], ['food', 'Food'], ['progress', 'Progress'], ['settings', 'Settings']];
  $('nav').innerHTML = tabs.map(([v, l]) => `<button data-do="go:${v}" class="${v === name ? 'on' : ''}" ${v === name ? 'aria-current="page"' : ''}>${l}</button>`).join('');
  scrollTo(0, top ? 0 : y);
  tick();
}

// ---------- rest timer, sound, screen ----------
let scheduled = null;
function scheduleBeep(seconds) {
  try {
    audio ||= new AudioContext();
    audio.resume();
    scheduled?.stop();
    const o = audio.createOscillator();
    const g = audio.createGain();
    g.gain.value = 0.25;
    o.frequency.value = 880;
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + seconds);
    o.stop(audio.currentTime + seconds + 0.5);
    scheduled = o;
  } catch { /* sound is a bonus; the on-screen timer still works */ }
}
function stopBeep() { try { scheduled?.stop(); } catch { /* already stopped */ } scheduled = null; }

function tick() {
  const a = active();
  const el = $('timer');
  if (!a?.restEndsAt || Date.now() - a.restEndsAt > 60000) { el.hidden = true; return; }
  const left = secondsLeft(a.restEndsAt);
  if (el.hidden || !el.firstChild) {
    el.innerHTML = '<span></span><b></b><button data-do="rest:30">+30 s</button><button data-do="rest:0">Close</button>';
    el.hidden = false;
  }
  el.children[0].textContent = left ? 'Rest' : 'Rest over';
  el.children[1].textContent = clock(left);
}

async function keepAwake() {
  if (!active() || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  if (wakeLock && !wakeLock.released) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch { /* battery saver can refuse */ }
}
function release() { wakeLock?.release(); wakeLock = null; }

// ---------- actions ----------
async function putSession(changes) {
  await db.put('sessions', { ...active(), ...changes });
  await load();
}

const actions = {
  async go(v) { view = v; notice = ''; armed = null; await ensurePlan(); render(true); },
  async saveProfile() {
    const f = new FormData($('profile'));
    const old = profile();
    const next = {
      ...old,
      daysPerWeek: Number(f.get('daysPerWeek')),
      minutes: Number(f.get('minutes')),
      startDate: old.startDate || f.get('startDate') || todayIso(),
      equipment: f.getAll('equipment'),
      protect: f.getAll('protect'),
      restWalks: f.has('restWalks'),
      step: Number(f.get('step')),
      maxWeight: Math.max(5, Number(f.get('maxWeight')) || 90),
    };
    await db.put('kv', { key: 'profile', value: next });
    await load();
    // A week with nothing started yet is rebuilt so the change shows at once.
    const plan = currentPlan();
    if (plan && !S.sessions.some((s) => s.planId === plan.id)) {
      await db.del('plans', plan.id);
      await load();
    }
    await ensurePlan();
    view = 'today';
    notice = old.startDate ? 'Settings saved.' : '';
    render(true);
  },
  async start(i) {
    if (active()) return actions.go('workout');
    const plan = await ensurePlan();
    const easy = lighterToday();
    const day = dayShown(plan, Number(i), easy);
    // lighter = lower weights, and these sets do not count against your next normal weight.
    const lighter = easy || Boolean(plan.adapt?.deload);
    const now = Date.now();
    await db.put('sessions', { id: `s-${now}`, planId: plan.id, dayIndex: Number(i), date: todayIso(), title: day.title, day, place: profile().place || 'home', lighter, status: 'active', startedAt: now, checks: {}, restEndsAt: null });
    await load();
    view = 'workout';
    notice = '';
    render(true);
    keepAwake();
  },
  bump(key, field, by) {
    const [sid, exId, n] = key.split('|');
    const session = S.sessions.find((s) => s.id === sid);
    const d = { ...draftFor(session, session.day.exercises.find((x) => x.exId === exId), Number(n)) };
    d[field] = Math.max(0, (Number(d[field]) || 0) + Number(by));
    drafts[key] = d;
    render();
  },
  rir(key, v) {
    const [sid, exId, n] = key.split('|');
    const session = S.sessions.find((s) => s.id === sid);
    drafts[key] = { ...draftFor(session, session.day.exercises.find((x) => x.exId === exId), Number(n)), rir: Number(v) };
    render();
  },
  async save(key) {
    const [sid, exId, n] = key.split('|');
    const session = S.sessions.find((s) => s.id === sid);
    const ex = session.day.exercises.find((x) => x.exId === exId);
    const d = draftFor(session, ex, Number(n));
    const e = byId[exId];
    const missing = (e.unit === 'lb' && (d.weight === '' || !(Number(d.weight) >= 0))) ? 'the weight' : !(Number(d.reps) > 0) ? 'the reps' : d.rir === null ? 'how many reps you had left' : '';
    if (missing) {
      alertLine(key, `Enter ${missing} first.`);
      return;
    }
    const old = S.sets.find((s) => s.id === key);
    await db.put('sets', { id: key, sessionId: sid, exId, n: Number(n), weight: e.unit === 'lb' ? Number(d.weight) : 0, reps: Number(d.reps), rir: Number(d.rir), at: old?.at || Date.now() });
    delete drafts[key];
    await load();
    if (!old && session.status === 'active') {
      await putSession({ restEndsAt: Date.now() + ex.rest * 1000 });
      scheduleBeep(ex.rest);
      keepAwake();
    }
    render();
  },
  async rest(seconds) {
    const add = Number(seconds);
    const a = active();
    if (add) {
      await putSession({ restEndsAt: Math.max(Date.now(), a.restEndsAt) + add * 1000 });
      scheduleBeep(secondsLeft(active().restEndsAt));
    } else {
      await putSession({ restEndsAt: null });
      stopBeep();
    }
    tick();
  },
  async finish() {
    const a = active();
    const n = S.sets.filter((s) => s.sessionId === a.id).length;
    if (!n) return;
    await putSession({ status: 'done', finishedAt: Date.now(), restEndsAt: null });
    drafts = {};
    stopBeep();
    release();
    view = 'today';
    notice = `Workout saved. You earned ${XP_PER_WORKOUT + n * XP_PER_SET} XP.`;
    render(true);
  },
  async discard() {
    if (armed !== 'discard') { armed = 'discard'; render(); return; }
    const a = active();
    for (const s of S.sets.filter((x) => x.sessionId === a.id)) await db.del('sets', s.id);
    for (const c of S.cardio.filter((x) => x.sessionId === a.id)) await db.del('cardio', c.id);
    await db.del('sessions', a.id);
    await load();
    armed = null;
    drafts = {};
    stopBeep();
    release();
    view = 'today';
    render(true);
  },
  async export() {
    const data = await exportData(db, APP_VERSION);
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `fitness-backup-${todayIso()}.json` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    notice = 'Backup saved to your Downloads folder.';
    render(true);
  },
  update() { if (!active()) waitingWorker?.postMessage('activate'); },
};

function alertLine(key, text) {
  const button = document.querySelector(`[data-do="save:${key}"]`);
  let line = button.previousElementSibling;
  if (!line.matches('.why')) {
    line = Object.assign(document.createElement('p'), { className: 'why' });
    line.setAttribute('role', 'alert');
    button.before(line);
  }
  line.textContent = text;
}

const changes = {
  async check(id, input) {
    await putSession({ checks: { ...active().checks, [id]: input.checked } });
    await syncFinisher(ctx, active(), id);
  },
  async weight(exId, input) {
    const value = Number(input.value);
    if (input.value === '' || !(value >= 0)) return;
    await db.put('kv', { key: `weight:${exId}`, value: { weight: value, at: Date.now() } });
    await load();
  },
  async import(_, input) {
    const file = input.files[0];
    if (!file) return;
    if (active()) { notice = 'Finish or cancel your workout before importing.'; render(true); return; }
    try {
      await importData(db, JSON.parse(await file.text()));
      await load();
      drafts = {};
      await ensurePlan();
      view = 'today';
      notice = 'Backup restored.';
    } catch (err) {
      notice = err instanceof SyntaxError ? 'That file is not a backup. Nothing was changed.' : err.message;
    }
    render(true);
  },
};

const fail = (err) => { console.error(err); notice = `Something went wrong: ${err.message}. Your saved data is safe.`; render(true); };

// Run actions one at a time so fast taps cannot interleave database writes.
let queue = Promise.resolve();
const run = (fn) => { queue = queue.then(fn).catch(fail); };

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]');
  if (!el) return;
  const [name, ...args] = el.dataset.do.split(':');
  run(() => actions[name](...args));
});
document.addEventListener('change', (e) => {
  const spec = e.target.dataset?.change;
  if (!spec) return;
  const [name, arg] = spec.split(':');
  run(() => changes[name](arg, e.target));
});
document.addEventListener('input', (e) => {
  const spec = e.target.dataset?.input;
  if (!spec) return;
  const [key, field] = spec.split(':');
  const [sid, exId, n] = key.split('|');
  const session = S.sessions.find((s) => s.id === sid);
  drafts[key] = { ...draftFor(session, session.day.exercises.find((x) => x.exId === exId), Number(n)), [field]: e.target.value === '' ? '' : Number(e.target.value) };
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  tick();
  keepAwake();
  // A new day or week may have started while the app was in the background.
  // Otherwise leave the page alone, so half-typed forms survive a switch to another app.
  if (!active() && shownDay !== todayIso()) run(async () => { await ensurePlan(); render(); });
});
setInterval(tick, 500);

// ---------- offline and updates ----------
async function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.register('sw.js');
  const offer = (worker) => { waitingWorker = worker; if (!active() && (view === 'today' || view === 'settings')) render(); };
  if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const next = reg.installing;
    next.addEventListener('statechange', () => {
      if (next.state === 'installed' && navigator.serviceWorker.controller) offer(next);
    });
  });
  // Reload only when you pressed "Update now".
  let asked = false;
  const update = actions.update;
  actions.update = () => { asked = true; update(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked) location.reload(); });
}

async function main() {
  for (const setup of [progress, training, meals, goals, music]) setup(ctx);
  db = await openDb();
  await load();
  persisted = (await navigator.storage?.persist?.()) || false;
  await ensurePlan();
  if (active()) view = 'workout';
  render(true);
  keepAwake();
  registerWorker().catch(console.error);
  const spotify = await finishSignIn();
  if (spotify) { notice = spotify; render(true); }
}
main().catch((err) => { $('view').textContent = `The app could not start: ${err.message}`; });
