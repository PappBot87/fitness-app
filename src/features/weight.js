// Body weight: quick entry, its own screen, the progress card, measurements and settings.
import { todayIso, addDays, daysBetween } from '../generator.js';
import { byId } from '../exercises.js';
import { dailyTarget } from '../nutrition.js';
import { backHeader, segmented, lineChart, icon, esc } from '../ui/parts.js';
import { openSheet, redrawSheet } from '../ui/sheet.js';
import { toLb, fromLb, shownWeight } from '../units.js';
import {
  MEASURES, FAT_SOURCES, BIG_JUMP, readWeight, rangeMessage, allWeighins, dayValues, averageAt, planWeighins,
  weightGoal, rangeDates, weightStats, trendText, compare, planMeasures, clearMeasures, measureChanges,
} from '../weight-math.js';

const $ = (id) => document.getElementById(id);
const clockOf = (at) => new Date(at).toTimeString().slice(0, 5);
const NONE = 'Not enough data yet';
const RANGE_CHOICES = [['7d', '7D'], ['30d', '30D'], ['90d', '90D'], ['6m', '6M'], ['1y', '1Y'], ['all', 'All'], ['custom', 'Dates']];

export default function setup(ctx) {
  const unit = () => (ctx.profile().bodyUnit === 'kg' ? 'kg' : 'lb');
  const num = (lb) => shownWeight(lb, unit());
  const amount = (lb) => (lb == null ? '–' : `${num(lb)} ${unit()}`);
  const signed = (lb) => {
    if (lb == null) return null;
    const v = Number(fromLb(lb, unit()).toFixed(1));
    return `${v > 0 ? '+' : ''}${v || 0} ${unit()}`;
  };
  const list = () => allWeighins(ctx.S.weighins, ctx.S.body);
  const goal = (days) => weightGoal(ctx.S.goalItems, ctx.kv('goals'), days);
  const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(iso.slice(0, 4) === todayIso().slice(0, 4) ? {} : { year: 'numeric' }) });
  const setProfile = (change) => ctx.setKv('profile', { ...ctx.kv('profile'), ...change });
  const openRow = (action, label) => `<button class="item" data-do="${action}"><span class="grow">${label}</span>${icon('chevron-right', 20)}</button>`;

  // ---------- quick entry ----------
  let draft = null;
  const original = () => (draft.id ? list().find((w) => w.id === draft.id) : null);

  function sheet() {
    if (!draft) return '';
    const u = unit();
    const last = list().filter((w) => w.id !== draft.id).at(-1);
    const step = (by, label, name) => `<button data-do="weight.step:${by}" aria-label="${label}">${icon(name, 24)}</button>`;
    const buttons = draft.ask === 'day'
      ? `<button class="go" data-do="weight.save:replace">Replace it</button><button class="ghost" data-do="weight.save:keep">Keep both</button>`
      : `<button class="go" data-do="weight.save">${draft.ask === 'big' ? 'Tap again to save' : 'Save'}</button>`;
    return `<h2>${draft.id ? 'Edit weigh-in' : 'Log weight'}</h2>
      ${segmented('weight.unit', [['lb', 'lb'], ['kg', 'kg']], u, 'Unit')}
      <div class="stepper">${step(-1, 'Less', 'minus')}<label>Weight (${u})<input id="weight-value" type="text" inputmode="decimal" step="any" autocomplete="off" placeholder="–" value="${esc(draft.text)}"></label>${step(1, 'More', 'plus')}</div>
      <p class="s" style="text-align:center">${last ? `Last: ${amount(last.lb)} on ${esc(day(last.date))}` : 'Your first weigh-in'}</p>
      <label class="f"><span>Date</span><input id="weight-date" type="date" max="${todayIso()}" value="${esc(draft.date)}"></label>
      <label class="f"><span>Time</span><input id="weight-time" type="time" value="${esc(draft.time)}"></label>
      <input id="weight-note" class="wide" type="text" maxlength="200" autocomplete="off" aria-label="Note" placeholder="Note (optional)" value="${esc(draft.note)}">
      <p class="why" id="weight-msg" role="alert" ${draft.message ? '' : 'hidden'}>${esc(draft.message)}</p>
      ${buttons}
      ${draft.id ? `<button class="link" data-do="weight.delete">${draft.armed ? 'Tap again to delete' : 'Delete'}</button>` : ''}
      <button class="link" data-do="sheet.close">Cancel</button>`;
  }

  // What is typed lives in the draft, so a redraw never loses it.
  document.addEventListener('input', (e) => {
    const key = { 'weight-value': 'text', 'weight-date': 'date', 'weight-time': 'time', 'weight-note': 'note' }[e.target.id];
    if (!key || !draft) return;
    draft[key] = e.target.value;
    if (key === 'text') draft.bad = e.target.validity.badInput;
    // A new number or date makes the old message out of date. Change the page in place so the keyboard stays.
    if ((key === 'text' || key === 'date') && draft.ask !== 'day') {
      Object.assign(draft, { message: '', ask: null });
      $('weight-msg').hidden = true;
      const button = document.querySelector('[data-do="weight.save"]');
      if (button) button.textContent = 'Save';
    }
  });

  const say = (message, ask = null) => { Object.assign(draft, { message, ask, armed: false }); redrawSheet(); };

  async function write(change) {
    for (const op of planWeighins({ weighins: ctx.S.weighins, body: ctx.S.body }, change)) {
      if (op.row) await ctx.put(op.store, op.row);
      else await ctx.del(op.store, op.del);
    }
  }
  function finish(message) {
    ctx.closeSheet();
    ctx.notify(message);
    ctx.render(true);
  }

  async function save(mode) {
    if (!draft) return;
    const old = original();
    const u = unit();
    // An untouched number keeps its exact stored value, so editing a note never shifts the weight.
    const lb = old && draft.text === shownWeight(old.lb, u) ? old.lb : draft.bad ? undefined : readWeight(draft.text, u);
    if (lb === null) return say('Enter your weight first.');
    if (lb === undefined) return say(rangeMessage(u));
    const { date, time } = draft;
    if (!date || date > todayIso()) return say('Pick today or an earlier date.');
    const others = list().filter((w) => w.id !== draft.id);
    const average = averageAt(dayValues(others), date);
    const key = `${lb}|${date}`;
    const changed = !old || old.lb !== lb || old.date !== date;
    if (changed && average && Math.abs(lb - average) / average > BIG_JUMP && draft.sure !== key) {
      draft.sure = key;
      return say(`That is more than 5% from your 7-day average of ${amount(average)}. Check the number, then tap again to save.`, 'big');
    }
    const same = others.filter((w) => w.date === date);
    if (same.length && (!old || old.date !== date) && !(mode && draft.askedDate === date)) {
      draft.askedDate = date;
      return say(`${day(date)} already has ${same.length === 1 ? `a weigh-in of ${amount(same[0].lb)}` : `${same.length} weigh-ins`}.`, 'day');
    }
    const at = time ? new Date(`${date}T${time}:00`).getTime() : null;
    const entry = { id: old?.id || `w-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, date, at, lb, note: draft.note.trim(), source: old?.source || 'manual', sourceId: old?.sourceId ?? null };
    // Editing only the number keeps the saved seconds.
    if (old?.at && at && clockOf(old.at) === time && old.date === date) entry.at = old.at;
    await write({ save: [entry], remove: mode === 'replace' ? same.map((w) => w.id) : [] });
    finish(`Saved ${amount(lb)} for ${day(date)}.`);
  }

  ctx.addActions({
    'weight.page': () => { ctx.closeSheet(); ctx.go('weight'); },
    'weight.open': (...parts) => {
      const id = parts.join(':');
      const old = id ? list().find((w) => w.id === id) : null;
      draft = old
        ? { id, text: shownWeight(old.lb, unit()), date: old.date, time: old.at ? clockOf(old.at) : '', note: old.note || '', message: '' }
        : { id: null, text: '', date: todayIso(), time: clockOf(Date.now()), note: '', message: '' };
      openSheet(sheet, () => { draft = null; });
    },
    'weight.step': (by) => {
      if (!draft) return;
      const u = unit();
      const from = draft.text === '' ? list().at(-1)?.lb : null;
      const start = draft.text === '' ? (from ? Number(shownWeight(from, u)) : null) : Number(draft.text);
      if (start === null) { $('weight-value').focus(); return; }
      draft.text = String(Math.round((start + Number(by) * 0.1) * 10) / 10);
      draft.bad = false;
      $('weight-value').value = draft.text;
    },
    async 'weight.unit'(next) {
      const old = unit();
      if (next === old) return;
      if (draft && draft.text !== '') {
        const saved = original();
        draft.text = saved && draft.text === shownWeight(saved.lb, old) ? shownWeight(saved.lb, next) : shownWeight(toLb(Number(draft.text), old), next);
      }
      if (draft) Object.assign(draft, { message: '', ask: null });
      await setProfile({ bodyUnit: next });
      ctx.render();
    },
    'weight.save': save,
    async 'weight.delete'() {
      if (!draft?.id) return;
      if (!draft.armed) { draft.armed = true; return redrawSheet(); }
      await write({ remove: [draft.id] });
      finish('Weigh-in deleted.');
    },
  });

  // ---------- body weight screen ----------
  let range = '30d';
  const custom = { from: '', to: '' };

  function chart(all, days, target, from, to) {
    const inside = (r) => r.date >= from && r.date <= to;
    const shown = days.filter(inside);
    if (shown.length < 2) return `<p class="s">${NONE}. The chart needs weigh-ins on 2 days in this period.</p>`;
    const u = unit();
    const value = (lb) => Number(shownWeight(lb, u));
    const span = daysBetween(from, to) + 1;
    const x = (date) => daysBetween(from, date);
    const count = Math.min(5, span);
    const tick = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', span > 200 ? { month: 'short', year: '2-digit' } : { month: 'short', day: 'numeric' });
    const xTicks = Array.from({ length: count }, (_, i) => { const at = Math.round((i * (span - 1)) / (count - 1)); return { x: at, label: tick(addDays(from, at)) }; });
    const lines = [
      { points: all.filter(inside).map((w) => ({ x: x(w.date), y: value(w.lb), label: day(w.date) })) },
      { main: true, points: shown.map((d) => { const y = value(averageAt(days, d.date)); return { x: x(d.date), y, label: `${new Date(`${d.date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · ${value(d.weight)}`, text: `${y} avg` }; }) },
    ];
    return `${lineChart({ lines, xTicks, unit: u, reference: target ? { y: value(target), label: `Target ${value(target)}` } : null, label: `Body weight in ${u}, ${day(from)} to ${day(to)}` })}
      <p class="s">Thick line: 7-day average. Thin line: each weigh-in. Touch the chart for a day.</p>`;
  }

  function comparison(days, from, to) {
    const today = todayIso();
    const S = ctx.S;
    const c = compare({ days, food: S.food, sessions: S.sessions, sets: S.sets, health: S.health, daily: S.daily, exercises: byId, proteinTarget: dailyTarget(ctx.kv('nutrition'), S.body, today).protein }, from, to, today);
    const row = (label, value, note = '') => `<div class="r" style="border-top:1px solid var(--border);padding-top:8px"><span>${label}${note ? `<br><span class="s">${note}</span>` : ''}</span>${value ? `<b style="text-align:right">${value}</b>` : `<span class="s" style="text-align:right">${NONE}</span>`}</div>`;
    const sleep = c.sleepHours !== null ? [`${c.sleepHours.toFixed(1)} h`, 'from your watch'] : [c.sleepRating !== null && `${c.sleepRating.toFixed(1)} of 5`, 'your own rating'];
    return `<div class="c" id="weight-compare"><h3>Same days, side by side</h3><p class="s">${esc(day(from))} to ${esc(day(to))}</p>
      ${row('Weight trend', signed(c.weight), '7-day average, first to last')}
      ${row('Average calories', c.kcal !== null && `${Math.round(c.kcal).toLocaleString('en-US')} a day`, `${c.foodDays} ${c.foodDays === 1 ? 'day' : 'days'} logged, estimates`)}
      ${row('Protein days hit', c.protein && `${c.protein.hit} of ${c.protein.of}`, 'logged days at today’s target')}
      ${row('Training volume', c.volume !== null && amount(c.volume).replace(/\.\d(?= )/, '').replace(/\d(?=(\d{3})+(?!\d))/g, '$&,'), `${c.workouts} ${c.workouts === 1 ? 'workout' : 'workouts'}, weight × reps`)}
      ${row('Average sleep', sleep[0], sleep[0] ? sleep[1] : '')}
      <p class="s">These happened over the same days. That alone does not show that one caused another.</p></div>`;
  }

  function historyRow(w) {
    return `<button class="item" data-do="weight.open:${esc(w.id)}" style="padding:6px 0"><span class="grow">${esc(day(w.date))}${w.at ? `, ${clockOf(w.at)}` : ''}${w.note || w.source !== 'manual' ? `<br><span class="s" style="overflow-wrap:anywhere">${esc([w.note, w.source !== 'manual' ? `from ${w.source}` : ''].filter(Boolean).join(' · '))}</span>` : ''}</span><b class="tn">${amount(w.lb)}</b>${icon('pencil', 18)}</button>`;
  }

  ctx.addView('weight', () => {
    const today = todayIso();
    const all = list();
    const days = dayValues(all);
    const g = goal(days);
    const s = weightStats(all, g, ctx.S.body, today);
    const { from, to } = rangeDates(range, days, today, custom);
    const shown = days.filter((d) => d.date >= from && d.date <= to);
    const change = shown.length > 1 ? shown.at(-1).weight - shown[0].weight : null;
    const toward = change && g?.start != null && Math.sign(change) === Math.sign(g.target - g.start);
    const stat = (label, value) => `<div><span class="s">${label}</span><b>${value ?? `<span class="s">${NONE}</span>`}</b></div>`;
    const percent = s?.percent == null ? null : `${s.percent > 0 ? '+' : ''}${Number(s.percent.toFixed(1)) || 0}%`;
    const history = all.slice().reverse();
    const date = (name, label, value) => `<label class="f"><span>${label}</span><input type="date" max="${today}" value="${esc(value)}" data-change="weight.date:${name}"></label>`;
    return `${backHeader('Body weight')}<div class="in" style="padding-top:8px">
      <div><div class="r" style="justify-content:flex-start;gap:14px"><span class="big" id="weight-current">${s ? amount(s.current) : '–'}</span>${change === null ? '' : `<span class="badge ${toward ? '' : 'flat'}">${signed(change)}</span>`}</div>
      <p class="s">${s ? `Latest day: ${esc(day(days.at(-1).date))}${change === null ? '' : `. Change shown since ${esc(day(shown[0].date))}.`}` : 'No weigh-ins yet.'}</p></div>
      <button class="go" data-do="weight.open">Log weight</button>
      ${segmented('weight.range', RANGE_CHOICES, range, 'Period')}
      ${range === 'custom' ? `<div class="c">${date('from', 'From', from)}${date('to', 'To', to)}</div>` : ''}
      <div id="weight-chart">${chart(all, days, g?.target, from, to)}</div>
      <div class="stats" id="weight-stats">
        ${stat('Starting', s && amount(s.first))}${stat('Current', s && amount(s.current))}
        ${stat('Target', g ? amount(g.target) : '<button class="link" data-do="go:progress" style="padding:0">Set a goal</button>')}${stat('Total change', signed(s?.total))}
        ${stat('Remaining', s?.remaining == null ? (g ? null : '–') : s.reached ? 'Reached' : amount(s.remaining))}${stat('Percent change', percent)}
        ${stat('7-day average', s?.average == null ? null : amount(s.average))}${stat('Change per week', signed(s?.perWeek))}
        ${stat('Change in a month', signed(s?.month))}${stat('Goal progress', s?.progress == null ? (g ? null : '–') : `${s.progress}%`)}
        ${stat('Highest', s && amount(s.highest))}${stat('Lowest', s && amount(s.lowest))}
      </div>
      <div class="c" id="weight-trend"><h3>Swing or trend?</h3><p>${esc(trendText(days, ctx.S.body, today, unit()))}</p></div>
      ${comparison(days, from, to)}
      <div class="c" id="weight-history"><h3>History</h3>${history.length ? `<div>${history.slice(0, 30).map(historyRow).join('')}</div>
        ${history.length > 30 ? `<details data-key="weight-older"><summary>${history.length - 30} older</summary><div>${history.slice(30).map(historyRow).join('')}</div></details>` : ''}` : `<p class="s">${NONE}.</p>`}</div>
      <div class="c"><h3>How the average works</h3><p class="s">It is the mean of the days with weigh-ins in the 7 days ending that day. Days you skip are left out, not counted as zero. Two or more weigh-ins on one day are averaged first.</p></div></div>`;
  });

  ctx.addActions({ 'weight.range': (next) => { range = next; ctx.render(); } });
  ctx.addChanges({ 'weight.date': (name, input) => { custom[name] = input.value; ctx.render(); } });

  // ---------- card on Progress ----------
  function spark(days) {
    const today = todayIso();
    const shown = days.filter((d) => d.date > addDays(today, -30) && d.date <= today);
    if (shown.length < 2) return '';
    const values = shown.map((d) => averageAt(days, d.date));
    const low = Math.min(...values);
    const range30 = Math.max(...values) - low;
    const first = shown[0].date;
    const span = daysBetween(first, shown.at(-1).date);
    const points = shown.map((d, i) => `${(3 + (daysBetween(first, d.date) / span) * 294).toFixed(1)},${(range30 > 0.5 ? 41 - ((values[i] - low) / range30) * 36 : 23).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 300 46" role="img" aria-label="7-day average over the last 30 days" style="display:block;width:100%"><polyline fill="none" stroke="var(--violet)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${points}"/></svg>`;
  }

  ctx.addCard('progress', 50, () => {
    const days = dayValues(list());
    const average = averageAt(days, todayIso());
    return `<div class="c" id="weight-card"><h3>Body weight</h3>
      ${days.length ? `<div class="r"><span class="big">${amount(days.at(-1).weight)}</span><span class="s" style="text-align:right">7-day average<br><b style="color:var(--ink)">${average === null ? NONE : amount(average)}</b></span></div>${spark(days)}` : `<p class="s">${NONE}.</p>`}
      <div>${openRow('weight.page', 'Open')}</div>
      <button class="ghost" data-do="weight.open">Log weight</button></div>`;
  });

  // ---------- measurements ----------
  let measureDate = null;
  let armedDate = null;
  const bodyRow = (date) => ctx.S.body.find((r) => r.date === date);
  const measured = (r) => Boolean(r) && MEASURES.some(([key]) => r[key] > 0);
  const unitText = (u) => (u === '%' ? '%' : ` ${u}`);
  const savedText = (row, key) => (row?.[key] > 0 ? `saved ${row[key]}` : '–');

  function measureForm(date) {
    const row = bodyRow(date);
    const box = ([key, label, u]) => `<label class="f"><span>${label} (${u === '%' ? '%, estimate' : u})</span><input id="body-${key}" type="text" inputmode="decimal" step="any" style="width:128px" placeholder="${esc(savedText(row, key))}"></label>`;
    return `<div class="c" id="body-form"><h3>Add or edit a day</h3>
      <label class="f"><span>Date</span><input id="body-date" type="date" max="${todayIso()}" value="${esc(date)}" data-change="body.date"></label>
      ${MEASURES.map(box).join('')}
      <label class="f"><span>Body fat from</span><select id="body-source"><option value="">${row?.bodyFatSource ? `Saved: ${esc(row.bodyFatSource)}` : 'Pick one'}</option>${FAT_SOURCES.map((v) => `<option value="${v}">${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select></label>
      <p class="s">An empty box keeps what is saved. Body fat from any home method is an estimate.</p>
      <p class="why" id="body-msg" role="alert" hidden></p>
      <button class="go" data-do="body.save">Save measurements</button>
      ${measured(row) ? `<button class="link" data-do="body.delete">${armedDate === date ? 'Tap again to delete' : 'Delete this day’s measurements'}</button>` : ''}</div>`;
  }

  ctx.addView('body', () => {
    const date = measureDate || todayIso();
    const rows = ctx.S.body.filter(measured).sort((a, b) => b.date.localeCompare(a.date));
    const tile = (m) => `<div><span class="s">${m.label}${m.key === 'bodyFat' ? ' (estimate)' : ''}</span><b>${m.latest === null ? '–' : `${esc(m.latest)}${unitText(m.unit)}`}</b>
      <span class="s">${m.change === null ? NONE : `${m.change > 0 ? '+' : ''}${m.change}${unitText(m.unit)} since ${esc(day(m.since))}`}${m.source ? `<br>from ${esc(m.source)}` : ''}</span></div>`;
    const history = (r) => `<button class="item" data-do="body.pick:${esc(r.date)}" style="padding:6px 0"><span class="grow">${esc(day(r.date))}<br><span class="s">${MEASURES.filter(([key]) => r[key] > 0).map(([key, label, u]) => `${label} ${esc(r[key])}${unitText(u)}${key === 'bodyFat' ? ` (${esc(r.bodyFatSource || 'source unknown')}, estimate)` : ''}`).join(' · ')}</span></span>${icon('pencil', 18)}</button>`;
    return `${backHeader('Measurements')}<div class="in" style="padding-top:8px">
      <div class="stats" id="body-stats">${measureChanges(ctx.S.body).map(tile).join('')}<div></div></div>
      ${measureForm(date)}
      <div class="c" id="body-history"><h3>History</h3>${rows.length ? `<div>${rows.slice(0, 12).map(history).join('')}</div>
        ${rows.length > 12 ? `<details data-key="body-older"><summary>${rows.length - 12} older</summary><div>${rows.slice(12).map(history).join('')}</div></details>` : ''}` : `<p class="s">${NONE}.</p>`}</div></div>`;
  });

  ctx.addCard('progress', 55, () => {
    const found = measureChanges(ctx.S.body).filter((m) => m.latest !== null);
    return `<div class="c" id="body-card"><h3>Measurements</h3>
      ${found.length ? found.map((m) => `<div class="r"><span class="s">${m.label}${m.key === 'bodyFat' ? ' (estimate)' : ''}</span><b>${esc(m.latest)}${unitText(m.unit)}</b></div>`).join('') : '<p class="s">Waist, chest, arm, thigh and body fat.</p>'}
      <div>${openRow('body.page', 'Open')}</div></div>`;
  });

  const bodySay = (text) => Object.assign($('body-msg'), { textContent: text, hidden: false });
  ctx.addActions({
    'body.page': () => { measureDate = null; armedDate = null; ctx.go('body'); },
    'body.pick': (date) => { measureDate = date; armedDate = null; ctx.render(); $('body-form').scrollIntoView(); },
    async 'body.save'() {
      const date = $('body-date').value;
      if (!date || date > todayIso()) return bodySay('Pick today or an earlier date.');
      const bad = MEASURES.find(([key]) => $(`body-${key}`).validity.badInput);
      if (bad) return bodySay(`${bad[1]} must be a number.`);
      const plan = planMeasures(bodyRow(date), date, Object.fromEntries(MEASURES.map(([key]) => [key, $(`body-${key}`).value])), $('body-source').value);
      if (plan.error) return bodySay(plan.error);
      await ctx.put('body', plan.row);
      measureDate = date;
      armedDate = null;
      ctx.notify(`Saved for ${day(date)}.`);
      ctx.render(true);
    },
    async 'body.delete'() {
      const date = $('body-date').value;
      const row = bodyRow(date);
      if (!measured(row)) return;
      if (armedDate !== date) {
        armedDate = date;
        document.querySelector('[data-do="body.delete"]').textContent = 'Tap again to delete';
        return;
      }
      const next = clearMeasures(row);
      if (next) await ctx.put('body', next);
      else await ctx.del('body', row.id);
      armedDate = null;
      ctx.notify('Measurements deleted.');
      ctx.render(true);
    },
  });
  // Show what is saved for the chosen day without wiping anything already typed.
  ctx.addChanges({
    'body.date': (_, input) => {
      measureDate = input.value || null;
      armedDate = null;
      const typed = Object.fromEntries(MEASURES.map(([key]) => [key, $(`body-${key}`).value]));
      ctx.render();
      for (const [key] of MEASURES) $(`body-${key}`).value = typed[key];
    },
  });

  // ---------- settings ----------
  ctx.addCard('settings', 5, () => {
    const time = ctx.profile().weighReminder || '';
    return `<h2>Body weight</h2><div class="c" id="weight-settings">
      <div class="f r"><span>Unit</span><div style="width:140px">${segmented('weight.unit', [['lb', 'lb'], ['kg', 'kg']], unit(), 'Body weight unit')}</div></div>
      <label class="f"><span>Daily weigh-in reminder</span><input type="time" value="${esc(time)}" data-change="weight.reminder"></label>
      ${time ? '<button class="link" data-do="weight.reminderOff">Turn reminder off</button>' : ''}
      <p class="s">The reminder shows in the app’s bell when you open the app after this time and have not weighed in that day. It cannot alert a closed phone, because this app has no server to send it.</p></div>`;
  });
  ctx.addActions({ async 'weight.reminderOff'() { await setProfile({ weighReminder: null }); ctx.render(); } });
  ctx.addChanges({ async 'weight.reminder'(_, input) { await setProfile({ weighReminder: input.value || null }); ctx.render(); } });
}
