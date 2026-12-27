// Food log, daily targets, supplements, recipes, meal prep and groceries.
import { todayIso, addDays } from '../generator.js';
import { ACTIVITY, PACES, dailyTarget, maintenanceSuggestion } from '../nutrition.js';
import { RECIPES, recipeById, perServing, parseDislikes, filterRecipes, planWeek, storagePlan, prepSteps, groceryList, amountText, groceryText } from '../recipes.js';
import { appHeader } from '../ui/parts.js';
import { shrinkImage } from './progress.js';
import * as photoAi from '../photo-ai.js';

const TEXT = 'style="width:100%;background:var(--deep);color:var(--ink);border:1px solid var(--line);border-radius:10px;font:inherit;min-height:44px;padding:4px 10px"';
const EMPTY = { name: '', kcal: '', protein: '', photo: null, editing: null };

export default function setup(ctx) {
  const { esc } = ctx;
  let day = null; // null means today
  let draft = { ...EMPTY };
  let armed = null;
  let flash = null; // {at, text}: a short message next to the button that caused it
  let maxMinutes = 0;
  let shuffle = 0;
  let estimating = null; // the photo being estimated
  let setupNote = '';

  const $ = (id) => document.getElementById(id);
  const today = () => todayIso();
  const shown = () => (day && day < today() ? day : today());
  const settings = () => ctx.kv('nutrition') || {};
  const favourites = () => ctx.kv('favourites') || [];
  const target = () => dailyTarget(settings(), ctx.S.body, today());
  const entries = (date) => ctx.S.food.filter((f) => f.date === date).sort((a, b) => a.at - b.at);
  const totals = (date) => entries(date).reduce((t, f) => ({ kcal: t.kcal + f.kcal, protein: t.protein + f.protein }), { kcal: 0, protein: 0 });
  const num = (v) => Math.round(v).toLocaleString('en-US');
  const newId = () => `f-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const message = (at) => (flash?.at === at ? `<p class="why" role="status">${esc(flash.text)}</p>` : '');
  const say = (at, text) => { flash = { at, text }; };
  const logFood = ({ name, kcal, protein, photo = null }, date) => ctx.put('food', { id: newId(), date, at: Date.now(), name, kcal, protein, photo });

  // Keep half-typed text when a button redraws the page.
  function keepDraft() {
    if (!$('meals-name')) return;
    for (const k of ['name', 'kcal', 'protein']) draft[k] = $(`meals-${k}`).value;
  }
  const redraw = () => ctx.render();
  const action = (fn) => async (...args) => {
    keepDraft();
    flash = null;
    const wasArmed = armed;
    armed = null;
    await fn(args.join(':'), wasArmed);
  };

  // ---------- food log ----------
  const meter = (label, have, goal, unit) => {
    const left = goal === null ? '' : have <= goal ? `${num(goal - have)}${unit} left` : `${num(have - goal)}${unit} over`;
    return `<div><div class="r"><b>${label}</b><span class="s">${num(have)}${unit}${goal === null ? '' : ` of ${num(goal)}${unit}`}</span></div>
      ${goal === null ? '' : `<div class="bar" role="img" aria-label="${label}: ${left}"><i style="width:${Math.min(100, (have / goal) * 100)}%"></i></div><p class="s">${left}</p>`}</div>`;
  };
  const thumb = (src, size = 56) => `<img src="${esc(src)}" alt="Food photo" style="width:${size}px;height:${size}px;object-fit:cover;border-radius:10px;flex:none">`;

  function entry(f) {
    const fav = favourites().some((x) => x.name.toLowerCase() === f.name.toLowerCase());
    return `<div class="set" data-food="${esc(f.id)}"><div class="r" style="justify-content:flex-start">${f.photo ? thumb(f.photo) : ''}<div style="overflow-wrap:anywhere"><b>${esc(f.name)}</b><p class="s">${num(f.kcal)} calories · ${num(f.protein)} g protein</p></div></div>
      <div class="chips"><button data-do="meals.edit:${esc(f.id)}">Edit</button><button data-do="meals.fav:${esc(f.id)}" aria-pressed="${fav}" class="${fav ? 'on' : ''}">${fav ? '★ Favorite' : '☆ Favorite'}</button><button data-do="meals.delete:${esc(f.id)}">${armed === f.id ? 'Tap again' : 'Delete'}</button></div></div>`;
  }

  function logCard() {
    const date = shown();
    const t = target();
    const sum = totals(date);
    const list = entries(date);
    const label = date === today() ? 'Today' : ctx.prettyDate(date);
    const field = (key, text, max) => `<label class="s">${text}<input id="meals-${key}" type="number" inputmode="decimal" min="0" max="${max}" value="${esc(draft[key])}" style="width:100%"></label>`;
    return `<div class="c" id="meals-log"><div class="r"><button data-do="meals.day:-1" aria-label="Previous day">‹</button><h3>${esc(label)}</h3><button data-do="meals.day:1" aria-label="Next day" ${date === today() ? 'disabled style="opacity:.35"' : ''}>›</button></div>
      ${meter('Calories', sum.kcal, t.kcal, '')}${meter('Protein', sum.protein, t.protein, ' g')}
      ${t.missing.length ? '<p class="s">No targets yet. Fill in "Your targets" below.</p>' : ''}
      ${list.length ? list.map(entry).join('') : '<p class="s">Nothing logged for this day.</p>'}</div>
    <div class="c" id="meals-form"><h3>${draft.editing ? 'Edit food' : 'Add food'}</h3>
      <label class="s">Name<input id="meals-name" type="text" maxlength="80" autocomplete="off" value="${esc(draft.name)}" ${TEXT}></label>
      <div class="steps">${field('kcal', 'Calories', 10000)}${field('protein', 'Protein (g)', 500)}</div>
      <div class="r">${draft.photo ? `${thumb(draft.photo, 72)}<button class="link" data-do="meals.unphoto">Remove photo</button>` : '<label class="btn" style="flex:1">Add a photo<input id="meals-photo" type="file" accept="image/*" data-change="meals.photo" hidden></label>'}</div>
      ${estimateRow()}
      ${message('form')}<button class="go" data-do="meals.save">${draft.editing ? 'Save change' : 'Add food'}</button>
      ${draft.editing ? '<button class="link" data-do="meals.cancel">Cancel edit</button>' : ''}</div>`;
  }

  function estimateRow() {
    if (!photoAi.ready()) return '<p class="s">The photo stays on this phone. Type the numbers yourself, or set up photo estimates in Settings.</p>';
    if (!draft.photo) return '<p class="s">Add a photo to get a calorie estimate.</p>';
    if (estimating === draft.photo) return '<p class="why" role="status">Estimating. This can take up to a minute.</p>';
    return '<button data-do="meals.estimate">Estimate calories</button><p class="s">Sends this photo and the name you typed to the AI service.</p>';
  }

  // Runs in the background, so it never holds up saving a set.
  async function runEstimate() {
    const photo = draft.photo;
    if (!photo || estimating === photo) return;
    const before = { kcal: draft.kcal, protein: draft.protein };
    estimating = photo;
    redraw();
    let text;
    let a = null;
    try {
      a = await photoAi.estimate(photo, draft.name.trim());
      text = a.food ? `About ${num(a.low)} to ${num(a.high)} calories and ${num(a.protein)} g protein: ${a.items.join('; ')}. This is a guess, so check it before you add it.` : 'No food found in that photo. Try another one or type the numbers yourself.';
    } catch (err) { text = err.message; }
    if (estimating === photo) estimating = null;
    // The photo was removed, saved or replaced while waiting.
    if (draft.photo !== photo) return;
    keepDraft();
    if (a?.food) {
      if (!draft.name.trim()) draft.name = a.name;
      // Numbers typed while waiting win over the guess.
      if (draft.kcal === before.kcal && draft.protein === before.protein) Object.assign(draft, { kcal: String(a.kcal), protein: String(a.protein) });
    }
    say('form', text);
    if ($('meals-form')) redraw();
  }

  function photoSettings() {
    const s = photoAi.saved();
    return `<h2>Food photo estimates</h2><div class="c">${photoAi.ready() ? '<p class="ok">Set up on this phone.</p>' : '<p class="s">Optional. Needs your own backend and AI key first.</p>'}
      <details data-key="photo-ai"><summary>${photoAi.ready() ? 'Change setup' : 'Set up'}</summary><div style="display:grid;gap:10px">
      <label class="s">Backend address<input id="photo-url" type="url" autocomplete="off" value="${esc(s.url || '')}" placeholder="https://name.workers.dev" ${TEXT}></label>
      <label class="s">App code (never the AI key)<input id="photo-code" type="password" autocomplete="off" value="${esc(s.code || '')}" ${TEXT}></label>
      <label class="f"><span>Send a food photo and its name to Anthropic's AI when I tap Estimate calories</span><input id="photo-agree" type="checkbox" style="flex:none" ${s.agreed ? 'checked' : ''}></label>
      <button class="go" data-do="photo.save">Save and check</button></div></details>
      <p id="photo-problem" class="why" role="status">${esc(setupNote)}</p>
      ${photoAi.ready() ? '<button data-do="photo.check">Check spending</button><button class="link" data-do="photo.forget">Turn off photo estimates</button>' : ''}</div>`;
  }

  // Free check that also shows what has been spent.
  async function checkBackend() {
    setupNote = 'Checking.';
    redraw();
    try {
      const u = await photoAi.status();
      setupNote = `Working. $${u.spent.toFixed(2)} of $${u.cap.toFixed(2)} used this month, ${u.photos} of ${u.daily} photos today.`;
    } catch (err) { setupNote = err.message; }
    // Leave the page alone if it changed or someone is typing.
    if (!$('photo-url') || document.activeElement?.tagName === 'INPUT') return;
    redraw();
  }

  function favouriteCard() {
    const favs = favourites();
    if (!favs.length) return '';
    const label = (f) => `<span style="overflow-wrap:anywhere;text-align:left">${esc(f.name)}</span><span class="s" style="flex:none;padding-left:8px">${num(f.kcal)} cal</span>`;
    return `<div class="c"><h3>Favorites</h3><p class="s">Tap to add to ${shown() === today() ? 'today' : esc(ctx.prettyDate(shown()))}.</p>
      ${favs.map((f) => `<button data-do="meals.quick:${esc(f.id)}" style="justify-content:space-between;padding:6px 14px">${label(f)}</button>`).join('')}${message('favs')}
      <details data-key="meals-favs"><summary>Remove favorites</summary>${favs.map((f) => `<div class="r"><span>${esc(f.name)}</span><button class="link" data-do="meals.unfav:${esc(f.id)}">Remove</button></div>`).join('')}</details></div>`;
  }

  // ---------- targets ----------
  function suggestionCard() {
    const s = maintenanceSuggestion(settings(), ctx.S.body, ctx.S.food, today());
    if (!s) return '';
    return `<div class="c"><h3>Change your calorie target?</h3><p>${esc(s.reason)}</p>
      <p class="why">New target: ${num(s.kcal)} calories a day (now ${num(target().kcal)}).</p>
      <div class="chips"><button data-do="meals.accept" class="on">Accept</button><button data-do="meals.keep">Keep</button></div></div>`;
  }

  function targetForm() {
    const n = settings();
    const t = target();
    const select = (name, label, list, value, blank) => `<label class="f"><span>${label}</span><select name="${name}" style="max-width:65%">${blank ? '<option value="">Choose</option>' : ''}${list.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
    const field = (name, label, value, hint = '') => `<label class="f"><span>${label}</span><input type="number" name="${name}" inputmode="numeric" min="0" value="${esc(value || '')}" placeholder="${hint}"></label>`;
    const summary = t.missing.length
      ? `<p class="why">To set targets, add: ${t.missing.join(', ')}.</p>${t.missing.includes('a weigh-in') ? '<button data-do="go:progress">Log your weight</button>' : ''}`
      : `<p><b>${num(t.kcal)} calories</b> and <b>${num(t.protein)} g protein</b> a day.</p><p class="s">About ${num(Math.round(t.maintenance / 10) * 10)} calories would keep your weight.</p>${t.limited ? '<p class="why">The target was raised to keep it at a safe level.</p>' : ''}`;
    return `<div class="c"><h3>Your targets</h3>${summary}
      <details data-key="meals-targets" ${t.missing.some((m) => m !== 'a weigh-in') ? 'open' : ''}><summary>Change target settings</summary>
      <form id="meals-targets" onsubmit="return false" style="display:grid;gap:10px">
      ${select('sex', 'Sex', [['female', 'Female'], ['male', 'Male']], n.sex, true)}
      ${field('birthYear', 'Birth year', n.birthYear)}
      ${field('feet', 'Height: feet', n.heightIn ? Math.floor(n.heightIn / 12) : '')}
      ${field('inches', 'and inches', n.heightIn ? String(n.heightIn % 12) : '')}
      ${select('activity', 'Activity', Object.entries(ACTIVITY).map(([k, v]) => [k, v.label]), n.activity, true)}
      ${select('pace', 'Goal', Object.entries(PACES).map(([k, v]) => [k, v.label]), n.pace || 'keep')}
      ${field('kcalOverride', 'My own calories', n.kcalOverride, 'auto')}
      ${field('proteinOverride', 'My own protein (g)', n.proteinOverride, 'auto')}
      <p class="s">Leave the last two empty to have them worked out for you. Safety limits still apply to calories.</p></form>
      ${message('targets')}<button class="go" data-do="meals.targets">Save targets</button></details>
      <p class="s">These are estimates, not medical advice.</p></div>`;
  }

  // ---------- recipes, plan, groceries ----------
  const dislikes = () => settings().dislikes || [];

  function recipeView(r) {
    const p = perServing(r);
    return `<details data-key="meals-r-${r.id}"><summary><span>${esc(r.name)} <span class="s">${r.minutes} min · ${p.protein} g protein</span></span></summary>
      <div class="set"><p><b>${p.kcal} calories, ${p.protein} g protein</b> a serving. Makes ${r.servings}.</p>
      <ul>${r.ingredients.map((i) => `<li>${esc(amountText(i))} ${esc(i.name)}</li>`).join('')}</ul>
      <ol style="margin:0;padding-left:20px">${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      <p class="s">${esc(r.tags.join(', '))}${r.freezes ? ' · freezes well' : ''}</p>
      ${message(r.id)}<button data-do="meals.eat:${r.id}">Add 1 serving to food log</button></div></details>`;
  }

  function recipeSection() {
    const list = filterRecipes({ maxMinutes, dislikes: dislikes() });
    return `<details data-key="meals-recipes"><summary>Recipes (${list.length} of ${RECIPES.length})</summary>
      <label class="f"><span>Max cooking time</span><select id="meals-time">${[[0, 'Any'], [15, '15 min'], [30, '30 min'], [40, '40 min']].map(([v, l]) => `<option value="${v}" ${v === maxMinutes ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="s">Leave out (use commas)<input id="meals-dislikes" type="text" value="${esc(dislikes().join(', '))}" placeholder="shrimp, onions" ${TEXT}></label>
      <button data-do="meals.filter" style="width:100%;margin:8px 0">Apply filters</button>
      ${list.length ? list.map(recipeView).join('') : '<p class="s">No recipes match. Try fewer filters.</p>'}</details>`;
  }

  function planSection() {
    const g = ctx.kv('groceries') || {};
    const pick = (id, label, value, from, to) => `<label class="f"><span>${label}</span><select id="meals-${id}">${Array.from({ length: to - from + 1 }, (_, i) => i + from).map((v) => `<option ${v === value ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
    const rows = g.picks?.length ? storagePlan(g.picks, g.people) : [];
    const keep = (r) => [r.fridge && `${r.fridge} in the fridge`, r.freeze && `${r.freeze} in the freezer`, r.fresh && `make ${r.fresh} fresh later in the week`].filter(Boolean).join(', ');
    return `<details data-key="meals-plan"><summary>Meal prep plan</summary>
      ${pick('lunches', 'Lunches to prep', g.lunches ?? 4, 0, 7)}${pick('dinners', 'Dinners to prep', g.dinners ?? 4, 0, 7)}${pick('people', 'Servings per meal', g.people ?? 1, 1, 6)}
      ${message('plan')}<button class="go" data-do="meals.plan">Make plan</button>
      ${rows.length ? `<h3 style="margin-top:12px">Your dishes</h3>${rows.map((r) => `<div class="set" style="margin-top:8px"><b>${esc(recipeById[r.id].name)}</b><p class="s">${r.meals} ${r.slot}${r.meals > 1 ? (r.slot === 'lunch' ? 'es' : 's') : ''}, ${r.portions} ${r.portions > 1 ? 'servings' : 'serving'}: ${keep(r)}.</p></div>`).join('')}
        <button class="link" data-do="meals.shuffle">Try other recipes</button>
        <h3>Prep day order</h3><ol style="margin:4px 0;padding-left:20px">${prepSteps(g.picks).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
        <h3 style="margin-top:8px">Storing it</h3><p class="s">Cooked food keeps 3 to 4 days in the fridge. Freeze anything you will eat after that. Thaw it in the fridge and reheat to 165 F.</p>` : ''}</details>`;
  }

  function grocerySection() {
    const items = ctx.kv('groceries')?.items || [];
    const aisles = [...new Set(items.map((i) => i.aisle))];
    return `<details data-key="meals-groceries"><summary>Grocery list${items.length ? ` (${items.length})` : ''}</summary>
      ${items.length ? `${aisles.map((a) => `<h3 style="margin-top:8px">${esc(a)}</h3>${items.filter((i) => i.aisle === a).map((i) => `<label class="f"><span>${esc(i.name)} <span class="s">${esc(amountText(i))}</span></span><input type="checkbox" style="flex:none" data-change="meals.grocery:${esc(i.name)}" ${i.done ? 'checked' : ''}></label>`).join('')}`).join('')}
        ${message('groceries')}<button data-do="meals.copy" style="width:100%">Copy list</button>` : '<p class="s">Make a meal prep plan to get a list.</p>'}</details>`;
  }

  async function makePlan() {
    const value = (id) => Number($(`meals-${id}`).value);
    const lunches = value('lunches');
    const dinners = value('dinners');
    const people = value('people');
    const t = target();
    const picks = planWeek({ lunches, dinners, people, target: t.missing.length ? null : t, maxMinutes, dislikes: dislikes(), shuffle });
    if (!picks.length) {
      say('plan', lunches + dinners ? 'No recipes match your filters.' : 'Choose at least 1 meal.');
      return redraw();
    }
    await ctx.setKv('groceries', { lunches, dinners, people, picks, items: groceryList(picks) });
    redraw();
  }

  // ---------- Today ----------
  function todayCard() {
    const t = target();
    const sum = totals(today());
    const part = (have, goal, word) => (have <= goal ? `<b>${num(goal - have)}</b> ${word} left` : `<b>${num(have - goal)}</b> ${word} over`);
    const body = t.missing.length
      ? `<p class="s">${num(sum.kcal)} calories and ${num(sum.protein)} g protein logged. Set your targets on the Food page.</p>`
      : `<p>${part(sum.kcal, t.kcal, 'calories')}<br>${part(sum.protein, t.protein, 'g protein')}</p>`;
    return `<div class="c"><h3>Food today</h3>${body}<button data-do="go:food">Open food log</button></div>`;
  }

  const daily = () => ctx.S.daily.find((r) => r.id === today());
  const shakeFavourite = () => favourites().find((f) => /shake/i.test(f.name));

  function supplementCard() {
    const row = daily() || {};
    const tick = (key, label) => `<label class="f"><span>${label}</span><input type="checkbox" data-change="meals.supp:${key}" ${row[key] ? 'checked' : ''}></label>`;
    let extra = '';
    if (row.shake) {
      const fav = shakeFavourite();
      const field = (id, label) => `<label class="s">${label}<input id="meals-shake-${id}" type="number" inputmode="decimal" min="0" style="width:100%"></label>`;
      if (entries(today()).some((f) => /shake/i.test(f.name))) extra = '<p class="ok">Your shake is in the food log.</p>';
      else if (fav) extra = `<p class="s">Not in your food log yet.</p><button data-do="meals.shake">Add shake to food log (${num(fav.kcal)} cal)</button>`;
      else extra = `<p class="s">To count the shake, type what is in it. The label will tell you.</p><div class="steps">${field('kcal', 'Calories')}${field('protein', 'Protein (g)')}</div><button data-do="meals.shake">Add shake to food log</button>`;
    }
    return `<div class="c"><h3>Supplements</h3>${tick('creatine', 'Creatine')}${tick('shake', 'Protein shake')}${extra}${message('shake')}</div>`;
  }

  ctx.addCard('food', 10, logCard);
  ctx.addCard('food', 12, favouriteCard);
  ctx.addCard('food', 15, suggestionCard);
  ctx.addCard('food', 20, targetForm);
  ctx.addCard('food', 30, () => `<div class="c"><h3>Meals</h3>${recipeSection()}${planSection()}${grocerySection()}</div>`);
  ctx.addCard('settings', 60, photoSettings);
  ctx.addCard('today', 30, todayCard);
  ctx.addCard('today', 35, supplementCard);

  // Checks typed calories and protein. Returns null if they are not usable.
  const numbers = (kcal, protein) => {
    const k = Number(kcal);
    const p = Number(protein || 0);
    return String(kcal).trim() !== '' && k >= 0 && k <= 10000 && p >= 0 && p <= 500 ? { kcal: Math.round(k), protein: Math.round(p) } : null;
  };

  ctx.addView('food', () => `${appHeader()}<div class="in"><h1>Nutrition</h1>${ctx.slot('food')}</div>`);
  ctx.addActions({
    'food.snap': () => ctx.go('food'),
    'food.water': () => ctx.go('food'),
    'meals.day': action((by) => {
      const next = addDays(shown(), Number(by));
      day = next < today() ? next : null;
      // An edit belongs to the day it came from.
      if (draft.editing) draft = { ...EMPTY };
      redraw();
    }),
    'meals.save': action(async () => {
      const name = draft.name.trim();
      const values = numbers(draft.kcal, draft.protein);
      if (!name || !values) {
        say('form', !name ? 'Type a name first.' : 'Type the calories as a number from 0 to 10000. Protein can be 0 to 500.');
        return redraw();
      }
      const old = ctx.S.food.find((f) => f.id === draft.editing);
      if (old) await ctx.put('food', { ...old, name, ...values, photo: draft.photo });
      else await logFood({ name, ...values, photo: draft.photo }, shown());
      draft = { ...EMPTY };
      say('form', old ? 'Change saved.' : `Added ${name}.`);
      redraw();
    }),
    'meals.edit': action((id) => {
      const f = ctx.S.food.find((x) => x.id === id);
      draft = { name: f.name, kcal: String(f.kcal), protein: String(f.protein), photo: f.photo, editing: id };
      redraw();
      $('meals-form').scrollIntoView({ block: 'center' });
    }),
    'meals.cancel': action(() => { draft = { ...EMPTY }; redraw(); }),
    'meals.estimate': action(() => { runEstimate(); }),
    'photo.save': async () => {
      const url = photoAi.cleanUrl($('photo-url').value);
      const code = $('photo-code').value.trim();
      const problem = !url ? 'Type the backend address. It starts with https://'
        : /^sk-/.test(code) ? 'That looks like an AI key. It belongs in Cloudflare only. Type your app code here.'
          : code.length < 12 ? 'The app code needs at least 12 characters.'
            : !$('photo-agree').checked ? 'Tick the box if you agree to send photos.' : '';
      if (problem) { setupNote = problem; $('photo-problem').textContent = problem; return; }
      photoAi.save(url, code);
      document.activeElement?.blur();
      checkBackend();
    },
    'photo.check': async () => { checkBackend(); },
    'photo.forget': async () => { photoAi.forget(); setupNote = 'Photo estimates are off. Nothing will be sent.'; redraw(); },
    'meals.unphoto': action(() => { draft.photo = null; redraw(); }),
    'meals.delete': action(async (id, wasArmed) => {
      if (wasArmed !== id) { armed = id; return redraw(); }
      await ctx.del('food', id);
      if (draft.editing === id) draft = { ...EMPTY };
      redraw();
    }),
    'meals.fav': action(async (id) => {
      const f = ctx.S.food.find((x) => x.id === id);
      const same = (x) => x.name.toLowerCase() === f.name.toLowerCase();
      const list = favourites();
      await ctx.setKv('favourites', list.some(same) ? list.filter((x) => !same(x)) : [...list, { id: newId(), name: f.name, kcal: f.kcal, protein: f.protein }]);
      redraw();
    }),
    'meals.unfav': action(async (id) => {
      await ctx.setKv('favourites', favourites().filter((f) => f.id !== id));
      redraw();
    }),
    'meals.quick': action(async (id) => {
      const f = favourites().find((x) => x.id === id);
      await logFood(f, shown());
      say('favs', `Added ${f.name}.`);
      redraw();
    }),
    'meals.targets': action(async () => {
      const f = new FormData($('meals-targets'));
      const positive = (name) => (Number(f.get(name)) > 0 ? Math.round(Number(f.get(name))) : null);
      const feet = positive('feet');
      const next = {
        ...settings(),
        sex: f.get('sex') || null,
        birthYear: positive('birthYear'),
        heightIn: feet ? feet * 12 + (positive('inches') || 0) : null,
        activity: f.get('activity') || null,
        pace: f.get('pace'),
        kcalOverride: positive('kcalOverride'),
        proteinOverride: positive('proteinOverride'),
      };
      await ctx.setKv('nutrition', next);
      const left = target().missing.filter((m) => m !== 'a weigh-in');
      say('targets', left.length ? `Saved. Still needed or out of range: ${left.join(', ')}.` : 'Targets saved.');
      redraw();
    }),
    'meals.accept': action(async () => {
      const s = maintenanceSuggestion(settings(), ctx.S.body, ctx.S.food, today());
      if (s) await ctx.setKv('nutrition', { ...settings(), adjust: (settings().adjust || 0) + s.change, reviewedOn: today() });
      redraw();
    }),
    'meals.keep': action(async () => {
      await ctx.setKv('nutrition', { ...settings(), reviewedOn: today() });
      redraw();
    }),
    'meals.filter': action(async () => {
      maxMinutes = Number($('meals-time').value);
      await ctx.setKv('nutrition', { ...settings(), dislikes: parseDislikes($('meals-dislikes').value) });
      redraw();
    }),
    'meals.eat': action(async (id) => {
      const r = recipeById[id];
      const p = perServing(r);
      await logFood({ name: r.name, kcal: p.kcal, protein: p.protein }, shown());
      say(id, `Added to ${shown() === today() ? 'today' : ctx.prettyDate(shown())}.`);
      redraw();
    }),
    'meals.plan': action(() => { shuffle = 0; return makePlan(); }),
    'meals.shuffle': action(() => { shuffle += 1; return makePlan(); }),
    'meals.copy': action(async () => {
      const text = groceryText(ctx.kv('groceries').items);
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const box = Object.assign(document.createElement('textarea'), { value: text });
        document.body.append(box);
        box.select();
        const ok = document.execCommand('copy');
        box.remove();
        if (!ok) { say('groceries', 'Could not copy on this phone.'); return redraw(); }
      }
      say('groceries', 'List copied.');
      redraw();
    }),
    'meals.shake': action(async () => {
      let shake = shakeFavourite();
      if (!shake) {
        const values = numbers($('meals-shake-kcal').value, $('meals-shake-protein').value);
        if (!values) { say('shake', 'Type the calories first.'); return redraw(); }
        shake = { id: newId(), name: 'Protein shake', ...values };
        await ctx.setKv('favourites', [...favourites(), shake]);
      }
      await logFood(shake, today());
      redraw();
    }),
  });

  ctx.addChanges({
    'meals.photo': async (_, input) => {
      const file = input.files[0];
      if (!file) return;
      keepDraft();
      flash = null;
      try {
        draft.photo = await shrinkImage(file, 800);
      } catch (err) {
        console.warn(err);
        say('form', 'That photo could not be opened. Try another one.');
      }
      keepDraft(); // text typed while the photo was loading
      redraw();
    },
    'meals.supp': async (key, input) => {
      const row = daily() || { id: today(), date: today(), creatine: false, shake: false, sleep: null, feel: null, sore: false };
      await ctx.put('daily', { ...row, [key]: input.checked });
      flash = null;
      redraw();
    },
    'meals.grocery': async (name, input) => {
      const g = ctx.kv('groceries');
      await ctx.setKv('groceries', { ...g, items: g.items.map((i) => (i.name === name ? { ...i, done: input.checked } : i)) });
    },
  });
}
