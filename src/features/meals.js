// Food log, water, daily targets, supplements, recipes, meal prep and groceries.
import { todayIso, addDays } from '../generator.js';
import { ACTIVITY, PACES, dailyTarget, maintenanceSuggestion } from '../nutrition.js';
import { MEALS, FULL_DAY, mealForHour, foodValues, perServingText, dayTotals, weekPattern } from '../food-math.js';
import { lookupBarcode } from '../food-lookup.js';
import { COMPARISONS, portionDiff, usualFor, rememberPortion, forgetPortion } from '../portions.js';
import { RECIPES, recipeById, perServing, parseDislikes, filterRecipes, planWeek, storagePlan, prepSteps, groceryList, amountText, groceryText } from '../recipes.js';
import { appHeader, picker, icon } from '../ui/parts.js';
import { shrinkImage } from './progress.js';
import * as photoAi from '../photo-ai.js';

const TEXT = 'style="width:100%;background:var(--deep);color:var(--ink);border:1px solid var(--line);border-radius:10px;font:inherit;min-height:44px;padding:4px 10px"';
const FIELDS = [['kcal', 'Calories'], ['protein', 'Protein (g)'], ['carbs', 'Carbs (g)'], ['fat', 'Fat (g)'], ['fibre', 'Fibre (g)']];
const BARS = [['protein', 'Protein', '#cf8cfa'], ['carbs', 'Carbs', '#fa8ad2'], ['fat', 'Fat', '#cf8cfa'], ['fibre', 'Fibre', '#fa8ad2']];
const GLASS = 250;
const fresh = () => ({ name: '', kcal: '', protein: '', carbs: '', fat: '', fibre: '', servings: '1', meal: mealForHour(new Date().getHours()), uncertain: '', photo: null, editing: null, source: 'manual', barcode: null, remember: true, usual: '1', planned: '1' });

export default function setup(ctx) {
  const { esc } = ctx;
  let day = null; // null means today
  let picking = false; // the date field is showing
  let draft = fresh();
  let armed = null;
  let flash = null; // {at, text}: a short message next to the button that caused it
  let maxMinutes = 0;
  let shuffle = 0;
  let estimating = null; // the photo being estimated
  let setupNote = '';
  const sips = []; // water taps made since the app opened, so undo takes back the right amount

  const $ = (id) => document.getElementById(id);
  const today = () => todayIso();
  const shown = () => (day && day < today() ? day : today());
  const settings = () => ctx.kv('nutrition') || {};
  const favourites = () => ctx.kv('favourites') || [];
  const memory = () => ctx.kv('portionMemory') || {};
  const target = () => dailyTarget(settings(), ctx.S.body, today());
  const order = (f) => { const i = MEALS.findIndex(([id]) => id === f.meal); return i < 0 ? MEALS.length : i; };
  const entries = (date) => ctx.S.food.filter((f) => f.date === date).sort((a, b) => order(a) - order(b) || a.at - b.at);
  const num = (v) => Math.round(v).toLocaleString('en-US');
  const newId = () => `f-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const message = (at) => (flash?.at === at ? `<p class="why" role="status">${esc(flash.text)}</p>` : '');
  const say = (at, text) => { flash = { at, text }; };
  const dayWord = () => (shown() === today() ? 'today' : ctx.prettyDate(shown()));
  const mealLabel = (id) => MEALS.find(([m]) => m === id)?.[1] || 'Food';
  const logFood = (values, date) => ctx.put('food', { id: newId(), date, at: Date.now(), photo: null, meal: mealForHour(new Date().getHours()), ...values });
  const pick = (f) => ({ name: f.name, kcal: f.kcal, protein: f.protein ?? null, carbs: f.carbs ?? null, fat: f.fat ?? null, fibre: f.fibre ?? null });
  const sameName = (name) => (x) => x.name.toLowerCase() === name.trim().toLowerCase();

  const redraw = () => ctx.render();
  const action = (fn) => async (...args) => {
    flash = null;
    const wasArmed = armed;
    armed = null;
    await fn(args.join(':'), wasArmed);
  };

  // ---------- the day at the top ----------
  function dayPicker() {
    const t = today();
    const list = [[t, 'Today'], [addDays(t, -1), 'Yesterday'], ...[2, 3, 4, 5, 6].map((n) => [addDays(t, -n), ctx.prettyDate(addDays(t, -n))])];
    if (!list.some(([v]) => v === shown())) list.push([shown(), ctx.prettyDate(shown())]);
    return picker('meals.day', [...list, ['pick', 'Pick a date']], shown(), { label: 'Day' });
  }

  function gauge(sum, t) {
    const goal = t.missing.length ? null : t.kcal;
    const share = goal ? Math.min(1, sum.kcal / goal) : 0;
    const arc = 'M22.7 169.6A122 122 0 1 1 257.3 169.6';
    const eaten = sum.count ? num(sum.kcal) : '–';
    const [big, word] = goal === null ? [eaten, 'kcal eaten'] : sum.kcal > goal ? [num(sum.kcal - goal), 'kcal over'] : [num(goal - sum.kcal), 'kcal left'];
    return `<div class="gauge" style="margin-bottom:0"><svg viewBox="0 0 280 184" width="100%" role="img" aria-label="${esc(`${big} ${word}`)}">
      <defs><linearGradient id="meals-arc" gradientUnits="userSpaceOnUse" x1="14" y1="0" x2="266" y2="0"><stop offset="0" stop-color="#8b30f7"/><stop offset=".55" stop-color="#c052fb"/><stop offset="1" stop-color="#f27cee"/></linearGradient></defs>
      <path d="${arc}" fill="none" stroke="#2c2a36" stroke-width="20" stroke-linecap="round"/>
      ${share > 0 ? `<path d="${arc}" fill="none" stroke="url(#meals-arc)" stroke-width="20" stroke-linecap="round" pathLength="100" stroke-dasharray="${(share * 100).toFixed(1)} 200"/>` : ''}</svg>
      <div class="mid" style="inset:52px 0 auto"><b class="num" style="display:block;font-size:min(3.5rem,15vw);line-height:1.05">${big}</b><span style="display:block;font-size:min(1.3rem,5.6vw)">${word}</span>
      <span class="tn" style="display:block;margin-top:12px;font-size:min(1.06rem,4.6vw)">${goal === null ? 'No target yet' : `${eaten} / ${num(goal)} kcal`}</span></div></div>`;
  }

  function macros(sum, t) {
    const words = { protein: 'protein', carbs: 'carbs', fat: 'fat', fibre: 'fibre' };
    const rows = BARS.map(([k, label, colour]) => {
      const goal = t.missing.length ? null : t[k];
      const have = sum[k] === null ? '–' : num(sum[k]);
      const more = sum.unknown[k] && sum[k] !== null ? '+' : '';
      return `<div class="macro" data-macro="${k}"><span style="font-weight:600">${label}</span><div class="bar" role="img" aria-label="${esc(`${label}: ${have}${more}${goal === null ? ' g' : ` of ${num(goal)} g`}`)}"><i style="width:${goal && sum[k] ? Math.min(100, (sum[k] / goal) * 100).toFixed(1) : 0}%;background:${colour}"></i></div><span>${have}${more}${goal === null ? ' g' : ` / ${num(goal)} g`}</span></div>`;
    }).join('');
    const notes = BARS.filter(([k]) => sum.unknown[k]).map(([k]) => `${sum.unknown[k]} ${sum.unknown[k] === 1 ? 'food has' : 'foods have'} no ${words[k]} typed in`);
    return `<div>${rows}${notes.length ? `<p class="s">${notes.join('. ')}.</p>` : ''}</div>`;
  }

  const mealRow = (f) => `<button class="meal" data-food="${esc(f.id)}" data-do="meals.edit:${esc(f.id)}" style="gap:10px">${f.photo ? `<img class="pic" src="${esc(f.photo)}" alt="Food photo" style="width:116px">` : `<span class="pic" style="width:116px">${icon('utensils', 28)}</span>`}
    <span class="grow" style="overflow-wrap:anywhere"><b style="display:block;line-height:1.25;font-size:.97rem">${esc(f.name)}</b><span class="s">${mealLabel(f.meal)}</span></span><span class="tn" style="white-space:nowrap;font-size:.94rem">${num(f.kcal)} kcal</span>${icon('chevron-right', 18)}</button>`;

  function foodView() {
    const date = shown();
    const t = target();
    const list = entries(date);
    const sum = dayTotals(list);
    return `${appHeader()}<div class="in"><div class="titlerow"><h1>Nutrition</h1>${dayPicker()}</div>
      ${picking ? `<label class="f"><span>Date</span><input type="date" max="${today()}" value="${date}" data-change="meals.date"></label>` : ''}
      ${gauge(sum, t)}${macros(sum, t)}
      ${t.missing.length ? '<p class="s">No targets yet. Fill in "Your targets" below.</p>' : ''}
      <h2>Meals</h2>${list.length ? list.map(mealRow).join('') : `<p class="s">Nothing logged ${date === today() ? 'today' : 'for this day'}.</p>`}
      ${message('list')}<button class="go" data-do="meals.snap">${icon('camera', 24)}Snap a meal</button>
      <div class="chips"><button data-do="meals.add">${icon('plus', 20)}Add food</button>${'BarcodeDetector' in window ? `<button data-do="meals.scan">${icon('scan-barcode', 20)}Scan barcode</button>` : ''}</div>
      ${ctx.slot('food')}</div>`;
  }

  // ---------- add and edit sheet ----------
  function afterText() {
    const t = target();
    const values = foodValues(draft, draft.servings);
    if (!values) return 'Type the calories to see what is left after this food.';
    const sum = dayTotals([...entries(draftDate()).filter((f) => f.id !== draft.editing), values]);
    if (t.missing.length) return `This food: ${num(values.kcal)} kcal.`;
    const left = (have, goal, unit) => (have > goal ? `${num(have - goal)}${unit} over` : `${num(goal - have)}${unit} left`);
    const rest = BARS.filter(([k]) => values[k] !== null).map(([k, label]) => `${label.toLowerCase()} ${left(sum[k], t[k], ' g')}`);
    return `This food: ${num(values.kcal)} kcal. After it: ${left(sum.kcal, t.kcal, ' kcal')}${rest.length ? `, ${rest.join(', ')}` : ''}.`;
  }
  const draftDate = () => ctx.S.food.find((f) => f.id === draft.editing)?.date || shown();

  function diffText() {
    const [usual, planned] = [Number(draft.usual), Number(draft.planned)];
    const diff = portionDiff(draft.kcal.trim() === '' ? NaN : Number(draft.kcal), usual, planned);
    const words = `Usual ${usual}, planned ${planned} servings.`;
    if (diff === null) return `${words} Type the calories to compare.`;
    return `${words} ${diff ? `The planned portion is about ${num(Math.abs(diff))} kcal ${diff < 0 ? 'less' : 'more'}.` : 'Same calories.'}`;
  }

  function suggestHtml() {
    const usual = usualFor(memory(), draft.name);
    if (!usual || usual === Number(draft.servings)) return '';
    return `<div class="r"><span class="s">Your usual here is ${usual} servings.</span><button data-do="meals.usual">Use ${usual}</button></div>`;
  }

  function portionHelp() {
    const slider = (k, label) => `<label class="f"><span>${label}</span><input type="range" min="0.25" max="4" step="0.25" value="${esc(draft[k])}" data-draft="${k}" style="flex:1;max-width:60%;accent-color:var(--violet);min-height:44px"></label>`;
    return `<details data-key="meals-portion"><summary>Portion help</summary><div style="display:grid;gap:8px">
      <p class="s">Rough guides only. Hands and foods differ, so a label or a kitchen scale is better.</p>
      ${COMPARISONS.map((c) => `<p class="s"><b style="color:var(--ink)">${c.name}</b>: ${c.size}, roughly ${c.grams}.</p>`).join('')}
      ${slider('usual', 'Usual portion')}${slider('planned', 'Planned portion')}
      <p id="meals-diff" role="status">${diffText()}</p>
      <div class="chips"><button data-do="meals.planned">Use planned</button><button data-do="meals.remember">Remember my usual</button></div>
      ${usualFor(memory(), draft.name) ? '<button class="link" data-do="meals.forget">Forget my usual for this food</button>' : ''}
      ${message('portion')}</div></details>`;
  }

  function photoBlock() {
    const input = (id, label, iconName, extra = '') => `<label class="btn" style="flex:1">${icon(iconName, 20)}${label}<input id="${id}" type="file" accept="image/*" ${extra} data-change="meals.photo" hidden></label>`;
    const choose = `<div class="r">${input('meals-camera', 'Camera', 'camera', 'capture="environment"')}${input('meals-photo', 'Gallery', 'image')}</div>`;
    return draft.photo ? `<img src="${esc(draft.photo)}" alt="Food photo" style="width:100%;height:150px;object-fit:cover;border-radius:var(--r-m)"><button class="link" data-do="meals.unphoto">Remove photo</button>` : choose;
  }

  function scanBlock() {
    if (!('BarcodeDetector' in window)) return '';
    const input = (id, label, extra = '') => `<label class="btn" style="flex:1">${label}<input id="${id}" type="file" accept="image/*" ${extra} data-change="meals.barcode" hidden></label>`;
    return `<div class="r">${input('meals-scan', 'Scan barcode', 'capture="environment"')}${input('meals-scan-photo', 'Barcode in a photo')}</div>
      ${message('barcode')}${draft.barcode && !draft.found ? `<button data-do="meals.lookup">${icon('search', 20)}Look it up online</button><p class="s">Sends only the barcode number to Open Food Facts, a free public food database.</p>` : ''}${draft.barcode ? `<label class="f"><span>Remember barcode ${esc(draft.barcode)} for this food</span><input type="checkbox" data-draft="remember" ${draft.remember ? 'checked' : ''}></label>` : ''}`;
  }

  // Photo estimates are paid and off, so nothing shows unless they were set up on this phone.
  function estimateRow() {
    if (!photoAi.ready() || !draft.photo) return '';
    if (estimating === draft.photo) return '<p class="why" role="status">Estimating. This can take up to a minute.</p>';
    return '<button data-do="meals.estimate">Estimate calories</button><p class="s">Sends this photo and the name you typed to the AI service.</p>';
  }

  function sheetHtml() {
    const old = ctx.S.food.find((f) => f.id === draft.editing);
    const fav = draft.name.trim() && favourites().some(sameName(draft.name));
    const field = ([k, label]) => `<label class="s">${label}<input id="meals-${k}" class="wide" type="text" inputmode="decimal" min="0" step="any" data-draft="${k}" value="${esc(draft[k])}"></label>`;
    return `<div id="meals-sheet" style="display:grid;gap:12px">
      <div class="r"><h3>${draft.editing ? 'Edit food' : 'Add food'}${draftDate() === today() ? '' : ` for ${esc(ctx.prettyDate(draftDate()))}`}</h3><button class="icon" data-do="sheet.close" aria-label="Close">${icon('x', 24)}</button></div>
      ${photoBlock()}${estimateRow()}${scanBlock()}
      <label class="s">Name<input id="meals-name" class="wide" type="text" maxlength="80" autocomplete="off" data-draft="name" value="${esc(draft.name)}"></label>
      <div class="chips" role="group" aria-label="Meal">${MEALS.map(([id, label]) => `<button data-do="meals.type:${id}" class="${draft.meal === id ? 'on' : ''}" aria-pressed="${draft.meal === id}">${label}</button>`).join('')}</div>
      <div class="r"><span>Servings</span><span class="r"><button data-do="meals.step:-0.5" aria-label="Fewer servings">${icon('minus', 20)}</button><input id="meals-servings" type="text" inputmode="decimal" min="0.25" max="20" step="any" aria-label="Servings" data-draft="servings" value="${esc(draft.servings)}" style="width:72px;text-align:center"><button data-do="meals.step:0.5" aria-label="More servings">${icon('plus', 20)}</button></span></div>
      <div id="meals-suggest">${suggestHtml()}</div>
      <p class="s">Numbers for one serving. Leave a box empty if you do not know it.</p>
      <div class="steps">${FIELDS.map(field).join('')}</div>
      <p id="meals-after" role="status">${esc(afterText())}</p>
      ${portionHelp()}
      <label class="s">Anything you are not sure about?<input id="meals-uncertain" class="wide" type="text" maxlength="120" autocomplete="off" data-draft="uncertain" value="${esc(draft.uncertain)}" placeholder="oil, sauce, size"></label>
      ${message('form')}<button class="go" data-do="meals.save">${draft.editing ? 'Save change' : 'Save food'}</button>
      <div class="chips"><button data-do="meals.fav" aria-pressed="${Boolean(fav)}" class="${fav ? 'on' : ''}">${icon('star', 20)}Favorite</button>${old ? `<button data-do="meals.delete:${esc(old.id)}">${icon('trash-2', 20)}${armed === old.id ? 'Tap again' : 'Delete'}</button>` : '<button data-do="meals.clear">Start over</button>'}</div></div>`;
  }

  const openFood = () => ctx.openSheet(sheetHtml, () => {
    armed = null;
    flash = null;
    if (draft.editing) draft = fresh(); // a half-typed new food is kept
  });
  // Must stay synchronous: the camera only opens during the tap.
  function openWith(inputId) {
    openFood();
    try { $(inputId)?.click(); } catch { /* the sheet's own buttons still work */ }
  }

  // Keep what is typed, so a redraw never loses it, and update the numbers as you type.
  document.addEventListener('input', (e) => {
    const k = e.target.dataset?.draft;
    if (!k || !e.target.closest('#meals-sheet')) return;
    draft[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    $('meals-after').textContent = afterText();
    $('meals-diff').textContent = diffText();
    if (k === 'name' || k === 'servings') $('meals-suggest').innerHTML = suggestHtml();
  });

  // Runs in the background, so it never holds up saving a set.
  async function runLookup() {
    const mine = draft;
    say('barcode', 'Looking it up...');
    redraw();
    let found = null;
    let failed = !navigator.onLine;
    if (!failed) { try { found = await lookupBarcode(mine.barcode); } catch (err) { console.warn(err); failed = true; } }
    if (draft !== mine) return; // another food was opened meanwhile
    flash = null;
    if (found) {
      Object.assign(draft, { name: found.name, ...perServingText(found), servings: '1', found: true, uncertain: draft.uncertain || 'Numbers from Open Food Facts' });
      say('barcode', `Found in Open Food Facts. 1 serving here is ${found.portion}. Anyone can edit that database, so check it against the label.`);
    } else say('barcode', failed ? 'Could not reach the food database. Type the numbers from the label.' : 'Not in the food database yet. Type the numbers from the label.');
    redraw();
  }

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
    if (a?.food) {
      if (!draft.name.trim()) draft.name = a.name;
      // Numbers typed while waiting win over the guess.
      if (draft.kcal === before.kcal && draft.protein === before.protein) {
        Object.assign(draft, { kcal: String(a.kcal), protein: String(a.protein), servings: '1', source: 'photo' });
        if (!draft.uncertain) draft.uncertain = `Photo estimate, ${num(a.low)} to ${num(a.high)} kcal`;
      }
    }
    say('form', text);
    if ($('meals-sheet')) redraw();
  }

  function photoSettings() {
    if (!photoAi.ready()) return '';
    const s = photoAi.saved();
    return `<h2>Food photo estimates</h2><div class="c"><p class="ok">Set up on this phone.</p>
      <details data-key="photo-ai"><summary>Change setup</summary><div style="display:grid;gap:10px">
      <label class="s">Backend address<input id="photo-url" type="url" autocomplete="off" value="${esc(s.url || '')}" placeholder="https://name.workers.dev" ${TEXT}></label>
      <label class="s">App code (never the AI key)<input id="photo-code" type="password" autocomplete="off" value="${esc(s.code || '')}" ${TEXT}></label>
      <label class="f"><span>Send a food photo and its name to Anthropic's AI when I tap Estimate calories</span><input id="photo-agree" type="checkbox" style="flex:none" ${s.agreed ? 'checked' : ''}></label>
      <button class="go" data-do="photo.save">Save and check</button></div></details>
      <p id="photo-problem" class="why" role="status">${esc(setupNote)}</p>
      <button data-do="photo.check">Check spending</button><button class="link" data-do="photo.forget">Turn off photo estimates</button></div>`;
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

  // ---------- cards under the log ----------
  const daily = (date = today()) => ctx.S.daily.find((r) => r.id === date);
  const dayRow = (date) => daily(date) || { id: date, date, creatine: false, shake: false, sleep: null, feel: null, sore: false };

  async function addWater(date, ml) {
    const row = dayRow(date);
    const next = Math.max(0, (row.waterMl || 0) + ml);
    await ctx.put('daily', { ...row, waterMl: next || null });
    return next;
  }

  function waterCard() {
    const ml = daily(shown())?.waterMl;
    const glasses = ml ? Math.round((ml / GLASS) * 10) / 10 : null;
    return `<div class="c" id="meals-water"><div class="r"><h3>Water</h3><span class="tn">${ml ? `${glasses} ${glasses === 1 ? 'glass' : 'glasses'} · ${num(ml)} ml` : '–'}</span></div>
      <div class="chips"><button data-do="meals.water">${icon('droplet', 20)}Add ${GLASS} ml</button>${ml ? '<button data-do="meals.unwater">Undo</button>' : ''}</div></div>`;
  }

  function patternCard() {
    const t = target();
    const p = weekPattern(ctx.S.food, today(), t.missing.length ? null : t.protein);
    const stat = (label, value) => `<div><span class="s">${label}</span><b>${value}</b></div>`;
    const body = p.logged < 4 ? `<p class="s">Not enough data yet. ${p.logged} of 4 logged days.</p>`
      : `<div class="stats">${stat('Average calories', p.kcal === null ? '–' : num(p.kcal))}${stat('Protein target met', p.proteinDays === null ? '–' : `${p.proteinDays} of ${p.logged} days`)}${stat('Fully logged days', `${p.full} of 7`)}${stat('Most calories at', p.topMeal ?? '–')}</div>
        <p class="s">A day counts as fully logged from ${FULL_DAY} kcal. The average uses those days.</p>`;
    return `<div class="c" id="meals-week"><h3>Last 7 days</h3>${body}</div>`;
  }

  function favouriteCard() {
    const favs = favourites();
    if (!favs.length) return '';
    const label = (f) => `<span style="overflow-wrap:anywhere;text-align:left">${esc(f.name)}</span><span class="s" style="flex:none;padding-left:8px">${num(f.kcal)} kcal</span>`;
    return `<div class="c"><h3>Favorites</h3><p class="s">Tap to add to ${esc(dayWord())}.</p>
      ${favs.map((f) => `<button data-do="meals.quick:${esc(f.id)}" style="justify-content:space-between;padding:6px 14px">${label(f)}</button>`).join('')}${message('favs')}
      <details data-key="meals-favs"><summary>Remove favorites</summary>${favs.map((f) => `<div class="r"><span>${esc(f.name)}</span><button class="link" data-do="meals.unfav:${esc(f.id)}">Remove</button></div>`).join('')}</details></div>`;
  }

  const dayBefore = () => entries(addDays(shown(), -1));
  function repeatCard() {
    const list = dayBefore();
    if (!list.length) return '';
    const groups = [...new Set(list.map(order))].map((i) => ({ i, rows: list.filter((f) => order(f) === i) }));
    return `<div class="c" id="meals-repeat"><h3>${shown() === today() ? "Repeat yesterday's meal" : 'Repeat a meal from the day before'}</h3><p class="s">Tap to add to ${esc(dayWord())}.</p>
      ${groups.map(({ i, rows }) => `<button data-do="meals.repeat:${i}" style="justify-content:space-between;padding:6px 14px"><span style="text-align:left;overflow-wrap:anywhere">${mealLabel(rows[0].meal)}<span class="s" style="display:block">${esc(rows.map((f) => f.name).join(', '))}</span></span><span class="s" style="flex:none">${num(dayTotals(rows).kcal)} kcal</span></button>`).join('')}${message('repeat')}</div>`;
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
    const field = (name, label, value, hint = '') => `<label class="f"><span>${label}</span><input type="text" name="${name}" inputmode="numeric" min="0" value="${esc(value || '')}" placeholder="${hint}"></label>`;
    const summary = t.missing.length
      ? `<p class="why">To set targets, add: ${t.missing.join(', ')}.</p>${t.missing.includes('a weigh-in') ? '<button data-do="go:progress">Log your weight</button>' : ''}`
      : `<p><b>${num(t.kcal)} calories</b> and <b>${num(t.protein)} g protein</b> a day.</p>
        <p>Carbs ${num(t.carbs)} g, fat ${num(t.fat)} g, fibre ${num(t.fibre)} g.</p>
        <p class="s">These three are estimates. Fat is about 30% of your calories (at least 0.6 g per kg of body weight), carbs are the rest, and fibre is 14 g per 1000 calories.</p>
        <p class="s">Based on ${t.averaged ? 'your average weight over the last 7 days' : 'your latest weigh-in'}.</p><p class="s">About ${num(Math.round(t.maintenance / 10) * 10)} calories would keep your weight.</p>${t.limited ? '<p class="why">The target was raised to keep it at a safe level.</p>' : ''}`;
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
    const sum = dayTotals(entries(today()));
    const more = sum.unknown.protein && sum.protein !== null ? '+' : '';
    const protein = sum.protein || 0;
    const part = (have, goal, word) => (have <= goal ? `<b>${num(goal - have)}</b> ${word} left` : `<b>${num(have - goal)}</b> ${word} over`);
    const body = t.missing.length
      ? `<p class="s">${sum.count ? num(sum.kcal) : '–'} calories and ${sum.protein === null ? '–' : num(protein)}${more} g protein logged. Set your targets on the Food page.</p>`
      : `<p>${part(sum.kcal, t.kcal, 'calories')}<br>${part(protein, t.protein, 'g protein')}</p>${sum.unknown.protein ? '<p class="s">Some foods have no protein typed in.</p>' : ''}`;
    return `<div class="c"><h3>Food today</h3>${body}<button data-do="go:food">Open food log</button></div>`;
  }

  const shakeFavourite = () => favourites().find((f) => /shake/i.test(f.name));

  function supplementCard() {
    const row = daily() || {};
    const tick = (key, label) => `<label class="f"><span>${label}</span><input type="checkbox" data-change="meals.supp:${key}" ${row[key] ? 'checked' : ''}></label>`;
    let extra = '';
    if (row.shake) {
      const fav = shakeFavourite();
      const field = (id, label) => `<label class="s">${label}<input id="meals-shake-${id}" type="text" inputmode="decimal" min="0" style="width:100%"></label>`;
      if (entries(today()).some((f) => /shake/i.test(f.name))) extra = '<p class="ok">Your shake is in the food log.</p>';
      else if (fav) extra = `<p class="s">Not in your food log yet.</p><button data-do="meals.shake">Add shake to food log (${num(fav.kcal)} cal)</button>`;
      else extra = `<p class="s">To count the shake, type what is in it. The label will tell you.</p><div class="steps">${field('kcal', 'Calories')}${field('protein', 'Protein (g)')}</div><button data-do="meals.shake">Add shake to food log</button>`;
    }
    return `<div class="c"><h3>Supplements</h3>${tick('creatine', 'Creatine')}${tick('shake', 'Protein shake')}${extra}${message('shake')}</div>`;
  }

  ctx.addCard('food', 5, waterCard);
  ctx.addCard('food', 10, favouriteCard);
  ctx.addCard('food', 12, repeatCard);
  ctx.addCard('food', 13, patternCard);
  ctx.addCard('food', 15, suggestionCard);
  ctx.addCard('food', 20, targetForm);
  ctx.addCard('food', 30, () => `<div class="c"><h3>Recipes and shopping</h3>${recipeSection()}${planSection()}${grocerySection()}</div>`);
  ctx.addCard('settings', 60, photoSettings);
  ctx.addCard('today', 30, todayCard);
  ctx.addCard('today', 35, supplementCard);

  // Checks typed calories and protein for the shake. Returns null if they are not usable.
  const numbers = (kcal, protein) => foodValues({ kcal, protein });

  ctx.addView('food', foodView);
  ctx.addActions({
    'food.snap': action(() => {
      day = null;
      picking = false;
      ctx.go('food');
      draft = fresh();
      openWith('meals-camera');
    }),
    'food.water': action(async (arg) => {
      const ml = Number(arg);
      if (!(ml > 0 && ml <= 5000)) return;
      const total = await addWater(today(), ml);
      sips.push({ date: today(), ml });
      ctx.notify(`Added ${num(ml)} ml of water. ${num(total)} ml today.`);
      ctx.render();
    }),
    'meals.water': action(async () => {
      await addWater(shown(), GLASS);
      sips.push({ date: shown(), ml: GLASS });
      redraw();
    }),
    'meals.unwater': action(async () => {
      const i = sips.map((x) => x.date).lastIndexOf(shown());
      await addWater(shown(), -(i < 0 ? GLASS : sips.splice(i, 1)[0].ml));
      ctx.notify('');
      redraw();
    }),
    'meals.snap': action(() => { draft = fresh(); openWith('meals-camera'); }),
    'meals.add': action(() => { openFood(); }),
    'meals.scan': action(() => { draft = fresh(); openWith('meals-scan'); }),
    'meals.clear': action(() => { draft = fresh(); redraw(); }),
    'meals.type': action((id) => { draft.meal = id; redraw(); }),
    'meals.step': action((by) => {
      draft.servings = String(Math.min(20, Math.max(0.5, (Number(draft.servings) || 1) + Number(by))));
      redraw();
    }),
    'meals.usual': action(() => { draft.servings = String(usualFor(memory(), draft.name)); redraw(); }),
    'meals.planned': action(() => { draft.servings = draft.planned; redraw(); }),
    'meals.remember': action(async () => {
      if (!draft.name.trim()) { say('portion', 'Type a name first.'); return redraw(); }
      await ctx.setKv('portionMemory', rememberPortion(memory(), draft.name, Number(draft.usual)));
      say('portion', `Saved ${Number(draft.usual)} servings as your usual for this food.`);
      redraw();
    }),
    'meals.forget': action(async () => {
      await ctx.setKv('portionMemory', forgetPortion(memory(), draft.name));
      redraw();
    }),
    'meals.save': action(async () => {
      const name = draft.name.trim();
      const values = foodValues(draft, draft.servings);
      if (!name || !values) {
        say('form', !name ? 'Type a name first.' : 'Type the calories as a number from 0 to 10000. Protein can be 0 to 500. Servings can be up to 20.');
        return redraw();
      }
      const old = ctx.S.food.find((f) => f.id === draft.editing);
      const row = { name, ...values, photo: draft.photo, servings: Number(draft.servings), uncertain: draft.uncertain.trim() || null, ...(draft.meal && { meal: draft.meal }) };
      if (old) await ctx.put('food', { ...old, ...row });
      else await logFood({ ...row, source: draft.source }, shown());
      if (draft.barcode && draft.remember) {
        const one = foodValues(draft, 1);
        if (one) await ctx.setKv('barcodes', { ...ctx.kv('barcodes'), [draft.barcode]: { name, ...one } });
      }
      draft = fresh();
      ctx.closeSheet();
      say('list', old ? 'Change saved.' : `Added ${name}.`);
      redraw();
    }),
    'meals.edit': action((id) => {
      const f = ctx.S.food.find((x) => x.id === id);
      const servings = String(f.servings || 1);
      draft = { ...fresh(), name: f.name, ...perServingText(f), servings, usual: servings, planned: servings, meal: f.meal || '', uncertain: f.uncertain || '', photo: f.photo || null, editing: id };
      openFood();
    }),
    'meals.lookup': action(() => { runLookup(); }), // not awaited, so the app stays usable while it looks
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
    'photo.forget': async () => {
      photoAi.forget();
      setupNote = '';
      ctx.notify('Photo estimates are off. Nothing will be sent.');
      ctx.render(true);
    },
    'meals.unphoto': action(() => { draft.photo = null; redraw(); }),
    'meals.delete': action(async (id, wasArmed) => {
      if (wasArmed !== id) { armed = id; return redraw(); }
      await ctx.del('food', id);
      draft = fresh();
      ctx.closeSheet();
      redraw();
    }),
    // Favourite what is in the sheet, or take it off the list again.
    'meals.fav': action(async () => {
      const name = draft.name.trim();
      const list = favourites();
      if (name && list.some(sameName(name))) await ctx.setKv('favourites', list.filter((x) => !sameName(name)(x)));
      else {
        const values = foodValues(draft, draft.servings);
        if (!name || !values) { say('form', 'Type a name and the calories first.'); return redraw(); }
        await ctx.setKv('favourites', [...list, { id: newId(), name, ...values }]);
      }
      redraw();
    }),
    'meals.unfav': action(async (id) => {
      await ctx.setKv('favourites', favourites().filter((f) => f.id !== id));
      redraw();
    }),
    'meals.quick': action(async (id) => {
      const f = favourites().find((x) => x.id === id);
      await logFood({ ...pick(f), source: 'favourite' }, shown());
      say('favs', `Added ${f.name}.`);
      redraw();
    }),
    'meals.repeat': action(async (i) => {
      const rows = dayBefore().filter((f) => order(f) === Number(i));
      for (const f of rows) await logFood({ ...pick(f), photo: f.photo || null, meal: f.meal || mealForHour(new Date().getHours()), ...(f.servings && { servings: f.servings }), source: 'repeat' }, shown());
      say('repeat', `Added ${rows.length} ${rows.length === 1 ? 'food' : 'foods'}.`);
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
      await logFood({ name: r.name, kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat, fibre: null, source: 'recipe' }, shown());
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
    'meals.day': async (_, input) => {
      flash = null;
      picking = input.value === 'pick';
      if (!picking) day = input.value < today() ? input.value : null;
      redraw();
    },
    'meals.date': async (_, input) => {
      flash = null;
      if (input.value) day = input.value < today() ? input.value : null;
      picking = false;
      redraw();
    },
    'meals.photo': async (_, input) => {
      const file = input.files[0];
      if (!file) return;
      flash = null;
      try {
        draft.photo = await shrinkImage(file, 800);
      } catch (err) {
        console.warn(err);
        say('form', 'That photo could not be opened. Try another one.');
      }
      redraw();
    },
    // Looks only in the foods you saved yourself.
    'meals.barcode': async (_, input) => {
      const file = input.files[0];
      if (!file) return;
      flash = null;
      let code = null;
      try {
        const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
        code = (await new window.BarcodeDetector().detect(image))[0]?.rawValue || null;
        image.close();
      } catch (err) { console.warn(err); }
      if (!code) { say('barcode', 'No barcode found. Try closer and in good light.'); return redraw(); }
      const saved = ctx.kv('barcodes') || {};
      const found = (Object.hasOwn(saved, code) ? saved[code] : null);
      if (found) {
        Object.assign(draft, { name: found.name, ...perServingText(found), servings: '1', barcode: null, source: 'barcode' });
        say('barcode', 'Found in your saved foods. Check the servings.');
      } else {
        Object.assign(draft, { barcode: code, remember: true, source: 'barcode' });
        say('barcode', 'New barcode. Look it up, or type the numbers from the label.');
      }
      redraw();
    },
    'meals.supp': async (key, input) => {
      const row = dayRow(today());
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
