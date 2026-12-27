import { APP_VERSION } from './version.js';
import { openDb, STORES } from './db.js';
import { byId } from './exercises.js';
import { generateWeek, DEFAULT_PROFILE, todayIso, addDays, weekIndexFor, placeDay } from './generator.js';
import { adaptPlan, lightenDay } from './adapt.js';
import { proposeChanges, applyAnswers, planOptions, OBJECTIVES } from './coach.js';
import { xpTotal, levelFor } from './progression.js';
import { exportData, importData } from './backup.js';
import { secondsLeft, clock } from './timer.js';
import { appHeader, backHeader, icon, esc, mark, progressBar, watchCharts } from './ui/parts.js';
import { openSheet, closeSheet, redrawSheet, sheetOpen, watchSheet } from './ui/sheet.js';
import { estimateMinutes } from './workout-math.js';
import today from './features/today.js';
import workout, { HEALTH, unitLabel } from './features/workout.js';
import demo from './features/demo.js';
import weight from './features/weight.js';
import progress from './features/progress.js';
import training from './features/training.js';
import meals from './features/meals.js';
import goals from './features/goals.js';
import recovery from './features/recovery.js';
import { listCopies, saveCopy, readCopy } from './autosave.js';
import coach from './features/coach.js';
import music, { finishSignIn } from './features/music.js';

const $ = (id) => document.getElementById(id);

let db;
let S = {}; // in-memory copy of the database
let view = 'today';
let notice = '';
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
const lighterToday = () => S.daily.find((d) => d.date === todayIso())?.mode === 'lighter';
// A plan day as it would be done now: home or gym, and lighter if you chose that today.
function dayShown(plan, i, lighter) {
  const p = profile();
  const day = placeDay(plan.days[i], plan.days[i], p.place, p, { block: Math.floor(plan.weekIndex / 4), type: i % 2 });
  return lighter ? lightenDay(day) : day;
}

// ---------- automatic copies ----------
let copies = [];
async function autosave(name = `day-${todayIso()}`) {
  try {
    if (!profile().startDate) return;
    await saveCopy(name, await exportData(db, APP_VERSION));
    copies = await listCopies();
  } catch (err) { console.warn('No automatic copy', err); }
}
async function restore(data, { rescue = false } = {}) {
  if (!rescue) await autosave('before-import');
  const before = await exportData(db, APP_VERSION);
  await importData(db, data);
  try {
    await load();
    await ensurePlan();
    show('today');
  } catch (err) {
    // A file that cannot be shown is taken out again.
    console.error(err);
    await db.replaceAll(before.stores);
    await load();
    throw new Error('This backup file is damaged. Nothing was changed.');
  }
  notice = 'Backup restored.';
}
// Shown when the saved data cannot be opened, so there is always a way back.
async function rescueScreen(err) {
  console.error(err);
  copies = await listCopies().catch(() => []);
  $('nav').hidden = true;
  $('view').innerHTML = `<header class="head">${mark(30)}<span class="word">FitApp</span></header><div class="in"><h1>The app could not start</h1>
    <p>Do not delete the app. Your data is still on this phone.</p><p class="why" id="rescue-note" role="alert">${esc(err.message)}</p>
    <button class="go" data-do="rescue.reload">Try again</button>
    ${db ? `<button data-do="rescue.save">Save everything to a file first</button>
    ${copies.map((c) => `<button data-do="rescue.copy:${c.name}">Restore ${c.name.startsWith('before') ? 'the copy from before the last import' : `the copy from ${esc(prettyDate(c.name.slice(4, 14)))}`}</button>`).join('')}
    <label class="btn">Restore from a backup file<input type="file" accept="application/json,.json" data-change="rescue.import" hidden></label>` : '<p class="s">Close the app fully and open it again. If that does not help, restart the phone.</p>'}</div>`;
}
const rescue = async (read) => {
  try { await restore(await read(), { rescue: true }); location.reload(); } catch (err) { console.error(err); $('rescue-note').textContent = 'That copy could not be used. Try another one.'; }
};

// ---------- plans ----------
// The week from its rules, its settings and your answers. The same inputs always give the same week.
function buildPlan({ id, weekIndex, rules, settings }, previousPlan) {
  const mine = S.changes.filter((c) => c.planId === id);
  return { ...generateWeek({ profile: settings, weekIndex, previousPlan, sessions: S.sessions, adapt: applyAnswers(rules, mine), ...planOptions({ log: S.changes, mine, previousPlan, weekIndex }) }), rules, settings };
}
// After an answer: rebuild this week and keep the version it replaces. Workouts you already started keep their own copy.
async function rebuildPlan(why) {
  const plan = currentPlan();
  if (!plan?.rules) return;
  const previousPlan = S.plans.filter((x) => x.weekIndex < plan.weekIndex).sort((a, b) => b.weekIndex - a.weekIndex)[0] || null;
  const { versions = [], ...before } = plan;
  await db.put('plans', { ...buildPlan(plan, previousPlan), versions: [...versions, { at: Date.now(), why, mainSets: before.mainSets, walkMinutes: before.walkMinutes, focus: before.focus, days: before.days }] });
  await load();
}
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
    const id = `week-${index}`;
    // The rules look at the week before this week's own changes, so a rebuild proposes them again and keeps your answers.
    const earlier = S.changes.filter((c) => c.planId !== id);
    const full = generateWeek({ profile: p, weekIndex: index, previousPlan, sessions: S.sessions, adapt, ...planOptions({ log: earlier, mine: [], previousPlan, weekIndex: index }) });
    const wanted = proposeChanges({ profile: p, today: todayIso(), weekIndex: index, previousPlan, adapt, plan: full, data: S, log: earlier });
    // Answers already given for this week stay when the week is rebuilt after a settings change.
    const old = S.changes.filter((c) => c.planId === id);
    for (const c of old) if (!wanted.some((w) => w.key === c.key)) await db.del('changes', c.id);
    for (const w of wanted) {
      const kept = old.find((c) => c.key === w.key);
      await db.put('changes', { ...w, id: `${id}|${w.key}`, planId: id, weekIndex: index, at: kept?.at ?? Date.now(), status: kept?.status ?? (w.auto ? 'accepted' : 'proposed'), decidedAt: kept?.decidedAt ?? null });
    }
    await load();
    plan = buildPlan({ id, weekIndex: index, rules: adapt, settings: p }, previousPlan);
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
const slots = { today: [], week: [], food: [], progress: [], health: [], settings: [], workout: [] };
const slot = (page, from = 0, to = 99) => slots[page].filter((x) => x.order >= from && x.order <= to).sort((a, b) => a.order - b.order).map((x) => x.html()).join('');
export const ctx = {
  get S() { return S; },
  get db() { return db; },
  kv,
  esc,
  profile,
  active,
  currentPlan: () => currentPlan(),
  exercise: (id) => byId[id]?.name || id,
  rebuildPlan: (why) => rebuildPlan(why),
  ensurePlan: () => ensurePlan(),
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
  // Whole screens. fn returns HTML, or null to fall back to Today.
  addView(name, fn) { views[name] = fn; },
  addTick(fn) { ticks.push(fn); },
  // fn returns [[title, text, action], ...] for the bell.
  noticeSources: [],
  slot, dayShown, nextDayIndex, lighterToday,
  get actions() { return actions; },
  run: (fn) => run(fn),
  go: (v) => show(v),
  back: () => history.back(),
  closeSheet, openSheet,
  levelCard: () => levelCard(),
  updateCard: () => updateCard(),
  updateReady: () => Boolean(waitingWorker) && !active(),
  dayList: (plan, i) => dayList(plan, i),
  async startRest(seconds) {
    await putSession({ restEndsAt: Date.now() + seconds * 1000, restTotal: seconds });
    if (profile().sound !== false) scheduleBeep(seconds);
    scheduleBuzz(seconds);
    keepAwake();
  },
  stopRest: () => stopBeep(),
  endWorkout() { stopBeep(); release(); setTimeout(autosave, 500); },
};
const ticks = [];
let armedCopy = '';

// ---------- pieces ----------
const prettyDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const target = (ex) => `${ex.sets} ${ex.sets === 1 ? 'set' : 'sets'} of ${ex.repMin} to ${ex.repMax} ${unitLabel(byId[ex.exId])}`;
const levelCard = () => {
  const l = levelFor(xpTotal(S.sessions, S.sets));
  return `<div class="c"><div class="r"><h3>Level ${l.level}</h3><span class="s tn">${l.into} / ${l.size} XP</span></div>${progressBar(l.into / l.size, 'Progress to the next level')}</div>`;
};
const exerciseRows = (d) => `<div>${d.exercises.map((ex) => `<button class="item" data-do="demo:${ex.exId}">${icon('dumbbell', 22)}<span class="grow">${esc(byId[ex.exId].name)}<br><span class="s">${target(ex)}</span></span>${icon('chevron-right', 20)}</button>`).join('')}</div>`;
// The planned exercises, folded away on Today.
function dayList(plan, i) {
  const d = dayShown(plan, i, lighterToday());
  return `<div class="c" style="padding-block:4px"><details data-key="today-list"><summary>${d.exercises.length} exercises in this workout</summary>${exerciseRows(d)}</details></div>`;
}

function dayCard(plan, i) {
  const s = sessionFor(plan, i);
  const next = !active() && nextDayIndex(plan) === i;
  const d = s ? s.day : dayShown(plan, i, next && lighterToday());
  const status = s?.status === 'done' ? `<span class="badge">Done</span>` : s ? '<span class="badge flat">In progress</span>' : d.date === todayIso() ? '<span class="badge flat">Today</span>' : '';
  const button = s?.status === 'done' ? '' : s ? '<button class="go" data-do="go:workout">Resume workout</button>'
    : active() ? '' : `<button class="${next ? 'go' : ''}" data-do="start:${i}">Start workout</button>`;
  return `<div class="c"><div class="r"><div><h3>${esc(d.title)}</h3><p class="s">${esc(prettyDate(d.date))}, about ${estimateMinutes(d)} min</p></div>${status}</div>
    <details data-key="${plan.id}-${i}"><summary>${d.exercises.length} exercises</summary>${exerciseRows(d)}</details>${button}</div>`;
}

// ---------- views ----------
const views = {
  setup() {
    return `<header class="head">${mark(30)}<span class="word">FitApp</span></header><div class="in"><h1>Set up your trainer</h1>
    <p class="s">Everything you enter stays on this phone.</p>${profileForm()}
    <button class="go" data-do="saveProfile">Create my plan</button>
    <label class="btn">Restore from a backup<input type="file" accept="application/json,.json" data-change="import" hidden></label>${HEALTH}</div>`;
  },
  train() {
    const plan = currentPlan();
    const a = active();
    return `${appHeader()}<div class="in"><div class="titlerow"><h1>Train</h1><button data-do="go:library">${icon('book-open', 20)} Exercises</button></div>
      ${a ? `<div class="c"><h3>${esc(a.title)} is in progress</h3><button class="go split" data-do="go:workout"><span>Resume workout</span>${icon('arrow-right', 24)}</button></div>` : ''}
      <h2>Week ${plan.weekIndex + 1}</h2><p class="s" style="margin-top:-8px">${esc(prettyDate(plan.startDate))} to ${esc(prettyDate(addDays(plan.startDate, 6)))}</p>${slot('week', 0, 5)}${plan.days.map((d, i) => dayCard(plan, i)).join('')}${slot('week', 6)}</div>`;
  },
  settings() {
    return `${backHeader('Settings')}<div class="in" style="padding-top:8px">${updateCard()}
      <h2>You</h2><div class="c"><label class="f"><span>Name</span><input type="text" maxlength="30" autocomplete="off" style="width:180px" value="${esc(profile().name || '')}" data-change="profile.name"></label></div>
      <h2>Training</h2>${profileForm()}<button class="go" data-do="saveProfile">Save settings</button>
      <p class="s">A week you have already started stays as it is. Changes apply from your next new week.</p>
      ${slot('settings')}
      <h2>Backup</h2><div class="c"><p class="s">Your data lives only on this phone. Export a copy now and then.${kv('lastBackup') ? ` Last saved ${esc(prettyDate(kv('lastBackup')))}.` : ''}</p>
      <button data-do="export">Export backup file</button><button data-do="exportCsv">Export spreadsheet (CSV)</button>
      <label class="btn">Import backup file<input type="file" accept="application/json,.json" data-change="import" hidden></label>
      ${copies.length ? `<details data-key="copies"><summary>Automatic copies (${copies.length})</summary><p class="s">Made once a day and after each workout, kept on this phone only. Deleting the app removes them, so keep an exported file too.</p>${copies.map((c) => `<div class="r"><span>${c.name.startsWith('before') ? 'Before the last import' : esc(prettyDate(c.name.slice(4, 14)))}<br><span class="s">${new Date(c.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}, ${Math.max(1, Math.round(c.size / 1000))} KB</span></span><button data-do="copy.restore:${c.name}">${armedCopy === c.name ? 'Tap again to restore' : 'Restore'}</button></div>`).join('')}</details>` : ''}</div>
      <h2>About</h2><div class="c"><p>Version ${APP_VERSION}</p>
      <p class="s">Storage: ${persisted ? 'protected from automatic clearing' : 'not yet protected. Installing the app to your home screen helps.'}</p>
      <p class="s">Exercise drawings: <a href="https://github.com/everkinetic/data">Everkinetic</a> by Greg Priday, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>, shown with inverted colours. Stick drawings made for this app. Exercise videos: played from their makers' YouTube channels. Barcode lookups: <a href="https://openfoodfacts.org">Open Food Facts</a>, Open Database Licence. Photos: <a href="https://unsplash.com/license">Unsplash</a>, recoloured. Font: Figtree, SIL Open Font License. Icons: <a href="https://lucide.dev">Lucide</a>, ISC.</p></div></div>`;
  },
};

function updateCard() {
  return waitingWorker && !active() ? '<div class="c"><b>An update is ready</b><p class="s">Your data stays as it is.</p><button class="go" data-do="update">Update now</button></div>' : '';
}

function profileForm() {
  const p = profile();
  const start = p.startDate || (new Date().getHours() >= 17 ? addDays(todayIso(), 1) : todayIso());
  const opts = (list, sel) => list.map((v) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${v}</option>`).join('');
  const check = (name, value, label, on) => `<label class="f"><span>${label}</span><input type="checkbox" name="${name}" value="${value}" ${on ? 'checked' : ''}></label>`;
  return `<form id="profile" class="c" onsubmit="return false">
    ${p.startDate ? '' : '<label class="f"><span>Your name (optional)</span><input type="text" name="name" maxlength="30" autocomplete="off" style="width:160px"></label>'}
    ${p.startDate ? '' : `<label class="f"><span>Main goal</span><select name="objective" style="max-width:190px"><option value="">Choose later</option>${Object.entries(OBJECTIVES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>`}
    <label class="f"><span>Workouts per week</span><select name="daysPerWeek">${opts([2, 3, 4, 5], p.daysPerWeek)}</select></label>
    <label class="f"><span>Minutes per workout</span><select name="minutes">${opts([30, 40, 50, 60], p.minutes)}</select></label><p class="s">Approximate: a plan can run up to 5 minutes over.</p>
    <label class="f"><span>First workout date</span><input type="date" name="startDate" value="${esc(start)}" ${p.startDate ? 'disabled' : ''}></label>
    <h3>Equipment</h3>${[['dumbbells', 'Dumbbells'], ['bench', 'Bench'], ['incline', 'Bench inclines'], ['treadmill', 'Treadmill']].map(([v, l]) => check('equipment', v, l, p.equipment.includes(v))).join('')}
    <label class="f"><span>Heaviest dumbbell (lb)</span><input type="text" name="maxWeight" inputmode="numeric" min="5" max="200" value="${esc(p.maxWeight)}"></label>
    <label class="f"><span>Smallest weight jump (lb)</span><select name="step">${opts([2.5, 5, 10], p.step)}</select></label>
    ${check('restWalks', 'yes', 'Easy walks on 2 rest days (from week 2)', p.restWalks !== false)}
    <h3>Go easy on</h3>${['shoulder', 'knee', 'lower back'].map((v) => check('protect', v, v[0].toUpperCase() + v.slice(1), p.protect.includes(v))).join('')}
    <p class="s">Ticked areas remove the moves that stress them most. This is not medical advice.</p></form>`;
}

// ---------- rendering ----------
let shownDay = '';
const TABS = [['today', 'Today', 'house'], ['train', 'Train', 'dumbbell'], ['food', 'Food', 'utensils'], ['progress', 'Progress', 'chart-no-axes-column'], ['health', 'Health', 'heart']];
const PARENT = { workout: 'train', library: 'train', changes: 'train', goals: 'progress', report: 'progress', weight: 'progress', body: 'progress', settings: '' };
const scrolls = {}; // where each screen was left
// Every render replaces the page, so keyboard and screen-reader focus is put back on the same control, the next one like it, or the title.
function focusKeeper(top) {
  const el = document.activeElement;
  if (!el || el === document.body || !el.closest('#view,#nav') || el.matches('input:not([type=checkbox]),textarea')) return () => {};
  const spec = el.dataset.do || el.dataset.change;
  const kind = el.dataset.do ? 'do' : 'change';
  const inNav = Boolean(el.closest('#nav'));
  return () => {
    const all = spec ? [...document.querySelectorAll(`#view [data-${kind}],#nav [data-${kind}]`)] : [];
    const same = all.find((x) => x.dataset[kind] === spec) || (!top && all.find((x) => x.dataset[kind].split(':')[0] === spec.split(':')[0])) || (!top && document.querySelector('.dock button'));
    const to = top && !inNav ? document.querySelector('#view h1') : same || document.querySelector('#view h1');
    if (to?.tagName === 'H1') to.tabIndex = -1;
    to?.focus({ preventScroll: true });
  };
}
function render(top = false) {
  shownDay = todayIso();
  const open = new Set([...$('view').querySelectorAll('details[open]')].map((d) => d.dataset.key));
  const ready = Boolean(profile().startDate);
  const name = ready ? view : 'setup';
  const y = scrollY;
  const refocus = focusKeeper(top);
  let html = views[name]?.();
  if (html == null) { view = 'today'; html = views[ready ? 'today' : 'setup'](); }
  $('view').innerHTML = html;
  // One lasting status line, so screen readers announce it once and nothing else on the page.
  $('status').innerHTML = notice ? `<div class="in"><p class="health toast">${esc(notice)}</p></div>` : '';
  $('view').querySelectorAll('details').forEach((d) => { if (open.has(d.dataset.key)) d.open = true; });
  $('nav').hidden = !ready;
  const tab = PARENT[view] ?? (view === 'demo' ? (active() ? 'train' : tabBefore) : TABS.some(([v]) => v === view) ? view : tabBefore);
  if (TABS.some(([v]) => v === view)) tabBefore = view;
  $('nav').innerHTML = TABS.map(([v, l, i]) => `<button data-do="tab:${v}" class="${v === tab ? 'on' : ''}" ${v === tab ? 'aria-current="page"' : ''}>${icon(i === 'house' && v === tab ? 'house-on' : i, 25)}<span>${l}</span></button>`).join('');
  refocus();
  scrollTo(0, top ? 0 : y);
  redrawSheet();
  tick();
}
let tabBefore = 'today';
// Every screen change is a step in the browser history, so Android's back gesture works.
function show(v, { push = true, y = 0 } = {}) {
  scrolls[view] = scrollY;
  const changed = v !== view;
  view = v;
  notice = '';
  if (push && changed) history.pushState({ view: v }, '');
  render(true);
  if (y) scrollTo(0, y);
  if (changed) { $('view').classList.remove('view-in'); void $('view').offsetWidth; $('view').classList.add('view-in'); }
}
addEventListener('popstate', (e) => {
  if (sheetOpen()) { closeSheet(); history.pushState({ view }, ''); return; }
  const v = e.state?.view || 'today';
  show(v === 'workout' && !active() ? 'today' : v, { push: false, y: scrolls[v] || 0 });
});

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
let buzz = 0;
function scheduleBuzz(seconds) {
  clearTimeout(buzz);
  if (profile().haptic !== false) buzz = setTimeout(() => navigator.vibrate?.([120, 80, 120]), seconds * 1000);
}
function stopBeep() { clearTimeout(buzz); try { scheduled?.stop(); } catch { /* already stopped */ } scheduled = null; }

function tick() {
  const a = active();
  const el = $('timer');
  for (const f of ticks) f();
  // The workout screen has its own ring; elsewhere a small bar shows the rest.
  if (view === 'workout' || !a?.restEndsAt || Date.now() - a.restEndsAt > 60000) { el.hidden = true; return; }
  const left = secondsLeft(a.restEndsAt);
  if (el.hidden || !el.firstChild) {
    el.innerHTML = '<span></span><b></b><button data-do="rest:15">+15s</button><button data-do="rest:0">Close</button>';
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
  await db.put('sessions', { ...active(), touchedAt: Date.now(), ...changes });
  await load();
}

async function saveFile() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(await exportData(db, APP_VERSION))], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: `fitness-backup-${todayIso()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const actions = {
  async go(v) { closeSheet(); await ensurePlan(); show(v); },
  // A tab goes back to where you left it. Tapping the tab you are on goes to the top.
  async tab(v) {
    await ensurePlan();
    const to = v === 'train' && active() && view !== 'workout' ? 'workout' : v;
    show(to, { y: to === view ? 0 : scrolls[to] || 0 });
  },
  back() { history.back(); },
  'sheet.close': () => closeSheet(),
  async saveProfile() {
    const f = new FormData($('profile'));
    const old = profile();
    const next = {
      ...old,
      name: f.has('name') ? f.get('name').trim() : old.name,
      objective: f.has('objective') ? f.get('objective') || null : old.objective,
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
    show('today');
    notice = old.startDate ? 'Settings saved.' : '';
    render(true);
  },
  async start(i) {
    if (active()) return actions.go('workout');
    const plan = await ensurePlan();
    const easy = lighterToday();
    const shown = dayShown(plan, Number(i), easy);
    const day = { ...shown, exercises: shown.exercises.map((x) => ({ ...x, rest: kv(`rest:${x.exId}`) || x.rest })) };
    // lighter = lower weights, and these sets do not count against your next normal weight.
    const lighter = easy || Boolean(plan.adapt?.deload);
    const now = Date.now();
    await db.put('sessions', { id: `s-${now}`, planId: plan.id, dayIndex: Number(i), date: todayIso(), title: day.title, day, place: profile().place || 'home', lighter, status: 'active', startedAt: now, checks: {}, restEndsAt: null });
    await load();
    show('workout');
    keepAwake();
  },
  async rest(seconds) {
    const add = Number(seconds);
    const a = active();
    if (add) {
      await putSession({ restEndsAt: Math.max(Date.now(), a.restEndsAt) + add * 1000, restTotal: secondsLeft(Math.max(Date.now(), a.restEndsAt) + add * 1000) });
      if (profile().sound !== false) scheduleBeep(secondsLeft(active().restEndsAt));
      scheduleBuzz(secondsLeft(active().restEndsAt));
    } else {
      await putSession({ restEndsAt: null });
      stopBeep();
    }
    tick();
  },
  async export() {
    await saveFile();
    await ctx.setKv('lastBackup', todayIso());
    notice = 'Backup saved to your Downloads folder.';
    render(true);
  },
  async 'copy.restore'(name) {
    if (active()) { notice = 'Finish or cancel your workout before restoring.'; render(true); return; }
    if (armedCopy !== name) { armedCopy = name; render(); return; }
    armedCopy = '';
    const data = await readCopy(name);
    await restore(data);
    render(true);
  },
  // Spreadsheets of the logs most worth reading outside the app.
  exportCsv() {
    const cell = (v) => { const x = String(v ?? ''); return `"${(/^[=+@\-]/.test(x) && Number.isNaN(Number(x)) ? `'${x}` : x).replaceAll('"', '""')}"`; };
    const session = Object.fromEntries(S.sessions.map((s) => [s.id, s]));
    const rows = [['type', 'date', 'item', 'set', 'weight_lb', 'reps', 'reps_left', 'minutes', 'kcal', 'protein_g', 'note', 'meal', 'carbs_g', 'fat_g', 'fibre_g', 'distance_mi', 'speed_mph', 'incline', 'rpe', 'avg_hr', 'max_hr'],
      ...S.sets.map((s) => ['set', session[s.sessionId]?.date, byId[s.exId]?.name || s.exId, s.n, s.weight, s.reps, s.rir, '', '', '', session[s.sessionId]?.notes?.[s.exId]]),
      ...S.weighins.map((w) => ['weight', w.date, w.at ? new Date(w.at).toTimeString().slice(0, 5) : '', '', w.lb, '', '', '', '', '', w.note]),
      ...S.food.map((f) => ['food', f.date, f.name, '', '', '', '', '', f.kcal, f.protein, '', f.meal, f.carbs, f.fat, f.fibre]),
      ...S.cardio.map((c) => ['cardio', c.date, c.kind, '', '', '', '', c.minutes, '', '', c.effort, '', '', '', '', c.distance, c.speed, c.incline, c.rpe, c.avgHr, c.maxHr])];
    const url = URL.createObjectURL(new Blob([`\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: `fitapp-${todayIso()}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    notice = 'Spreadsheet saved to your Downloads folder.';
    render(true);
  },
  'rescue.reload': () => location.reload(),
  'rescue.copy': (name) => rescue(() => readCopy(name)),
  async 'rescue.save'() { await saveFile(); $('rescue-note').textContent = 'Saved to your Downloads folder.'; },
  update() { if (!active()) waitingWorker?.postMessage('activate'); },
};

const changes = {
  'profile.name': (_, input) => ctx.setKv('profile', { ...kv('profile'), name: input.value.trim() }),
  async weight(exId, input) {
    const value = Number(input.value);
    if (input.value === '' || !(value >= 0)) return;
    await db.put('kv', { key: `weight:${exId}`, value: { weight: value, at: Date.now() } });
    await load();
  },
  'rescue.import': (_, input) => input.files[0] && rescue(async () => JSON.parse(await input.files[0].text())),
  async import(_, input) {
    const file = input.files[0];
    if (!file) return;
    if (active()) { notice = 'Finish or cancel your workout before importing.'; render(true); return; }
    try {
      await restore(JSON.parse(await file.text()));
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
// Number boxes accept a comma or a point, and nothing else but digits.
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.matches?.('input[inputmode=decimal],input[inputmode=numeric]') || el.type !== 'text') return;
  const clean = el.value.replaceAll(',', '.').replace(/[^\d.]/g, '').replace(/(\..*?)\./g, '$1');
  if (clean === el.value) return;
  const at = el.selectionStart - (el.value.length - clean.length);
  el.value = clean;
  el.setSelectionRange(at, at);
}, true);
document.addEventListener('change', (e) => {
  const spec = e.target.dataset?.change;
  if (!spec) return;
  const [name, arg] = spec.split(':');
  run(() => changes[name](arg, e.target));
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
  for (const setup of [workout, demo, today, weight, progress, training, meals, goals, recovery, coach, music]) setup(ctx);
  watchSheet();
  watchCharts();
  db = await openDb();
  await load();
  persisted = (await navigator.storage?.persist?.()) || false;
  await ensurePlan();
  // Today stays underneath, so back always has somewhere to go inside the app.
  history.replaceState({ view: 'today' }, '');
  if (active()) { view = 'workout'; history.pushState({ view }, ''); }
  render(true);
  keepAwake();
  registerWorker().catch(console.error);
  listCopies().then(async (list) => { copies = list; if (!list.some((c) => c.name === `day-${todayIso()}.json`)) await autosave(); }).catch(() => {});
  const spotify = await finishSignIn();
  if (spotify) { notice = spotify; render(true); }
}
main().catch(rescueScreen);
