// Goals, the countdown, the weekly check-in and the reports.
import { goalProgress, weekSummary, monthRecap, buildReport, reportText, logSignature, periodOf, shiftPeriod, periodsWithData, REPORT_KINDS } from '../reports.js';
import { GOAL_KINDS, goalState, goalValue, allSeries } from '../performance.js';
import { byId } from '../exercises.js';
import { backHeader, lineChart, icon } from '../ui/parts.js';
import { openSheet, redrawSheet } from '../ui/sheet.js';
import { shownWeight, toLb } from '../units.js';
import { addDays, daysBetween, todayIso, weekIndexFor } from '../generator.js';

const FIELD = 'style="width:100%;background:var(--deep);color:var(--ink);border:1px solid var(--line);border-radius:10px;font:inherit;min-height:44px;padding:4px 10px"';
const num = (v, places = 0) => (v === null ? null : Number(v.toFixed(places)));
const signed = (v, places = 0) => `${v > 0 ? '+' : ''}${num(v, places)}`;
const dayText = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

export default function setup(ctx) {
  const { esc } = ctx;
  let draft = null; // the goal open in the sheet
  let report = null; // the period on screen: {kind, start, end}
  let custom = { from: '', to: '' };

  const date = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', ...(iso.slice(0, 4) === todayIso().slice(0, 4) ? {} : { year: 'numeric' }),
  });
  const goals = () => ctx.kv('goals');
  const bar = (percent) => `<div class="bar" role="img" aria-label="${percent} percent of the way"><i style="width:${percent}%"></i></div>`;

  // ---------- goals ----------
  function measureBlock(name, unit, m) {
    if (m.now === null) return `<div><h3>${name}</h3><p class="s">Target ${esc(m.target)} ${unit}. Log your ${name.toLowerCase()} to see your progress.</p></div>`;
    return `<div style="display:grid;gap:6px"><div class="r"><h3>${name}</h3><span class="s">${m.percent}% there</span></div>${bar(m.percent)}
      <p class="s">Start ${esc(m.start)} · Now ${esc(m.now)} · Target ${esc(m.target)} ${unit}</p></div>`;
  }

  const inUnit = (lb) => (lb === null ? null : `${shownWeight(lb, unitOfBody())} ${unitOfBody()}`);
  const shownMeasure = (m) => ({ ...m, ...Object.fromEntries(['start', 'now', 'target'].map((k) => [k, m[k] == null ? m[k] : shownWeight(m[k], unitOfBody())])) });
  // The weight below which a target counts as underweight (BMI 18.5), when the height is known.
  const lowest = () => { const h = ctx.kv('nutrition')?.heightIn; return h >= 48 ? (18.5 * h * h) / 703 : null; };

  function weightLines(w, targetDate) {
    if (!w || w.now === null) return '';
    const text = {
      reached: 'You reached your weight goal.',
      onpace: w.date && `At this pace you reach it around ${date(w.date)}.`,
      far: 'At this pace it would take more than 2 years.',
      flat: 'Your weight is holding steady right now.',
      wrong: 'Your weight is moving the other way right now.',
      nodata: 'Not enough data yet to guess a date.',
    }[w.status];
    return `<p>${text}</p>${lowest() && w.target < lowest() ? `<p class="why">This target is in the underweight range for your height (under about ${inUnit(lowest())}). Please talk to a doctor before aiming that low.</p>` : ''}${w.tooFast ? `<p class="why">Getting to ${inUnit(w.target)} by ${date(targetDate)} means losing more than 1% of your weight each week. That is hard to keep up. About ${inUnit(w.tooFast.suggest)} by then is more realistic.</p>` : ''}
      ${w.fastTrend ? '<p class="why">You are losing more than 1% a week. Please slow down and eat enough.</p>' : ''}`;
  }

  function goalBlocks(p, g) {
    return `${p.weight ? measureBlock('Weight', unitOfBody(), shownMeasure(p.weight)) + weightLines(p.weight, g.targetDate) : ''}${p.waist ? measureBlock('Waist', 'in', p.waist) : ''}`;
  }

  const countdown = (g, days) => (days > 0 ? `<p><span class="num" style="font-size:40px">${days}</span> ${days === 1 ? 'day' : 'days'} to go</p>`
    : days === 0 ? '<h2>Today is the day</h2>' : `<p class="s">Your goal date passed ${dayText(-days)} ago. Set a new one on Progress.</p>`)
    + `<p class="s">${date(g.targetDate)}</p>`;

  function form(g) {
    const v = (key) => esc(g?.[key] ?? '');
    return `<form id="goals-form" onsubmit="return false" style="display:grid;gap:10px">
      <label>What is the goal for?<input type="text" name="reason" maxlength="60" value="${v('reason')}" ${FIELD}></label>
      <label class="f"><span>Goal date</span><input type="date" name="targetDate" min="${addDays(todayIso(), 1)}" value="${v('targetDate')}"></label>
      <label class="f"><span>Target weight (${unitOfBody()})</span><input type="text" name="targetWeight" inputmode="decimal" step="any" value="${g?.targetWeight ? shownWeight(g.targetWeight, unitOfBody()) : ''}"></label>
      <label class="f"><span>Target waist (in)</span><input type="text" name="targetWaist" inputmode="decimal" step="any" value="${v('targetWaist')}"></label>
      <p class="s">Fill in what you want. You can leave the rest empty.</p>
      <p class="why" id="goals-error" role="alert"></p>
      <button class="go" data-do="goals.save">Save goal</button></form>`;
  }

  // ---------- goal list ----------
  const unitOfBody = () => ctx.profile().bodyUnit || 'lb';
  const unitFor = (g) => (g.kind === 'weight' ? unitOfBody() : g.kind === 'reps' && byId[g.exId]?.unit === 'sec' ? 'seconds' : GOAL_KINDS[g.kind].unit);
  const shown = (g, v) => (v === null ? '–' : g.kind === 'weight' ? shownWeight(v, unitOfBody()) : v.toLocaleString('en-US'));
  const goalName = (g) => `${GOAL_KINDS[g.kind].label}${g.exId ? `: ${byId[g.exId]?.name || g.exId}` : ''}`;
  const items = (archived) => ctx.S.goalItems.filter((g) => GOAL_KINDS[g.kind] && Boolean(g.archived) === archived).sort((a, b) => a.id.localeCompare(b.id));
  const short = (iso) => date(iso);

  function goalChart(g, state) {
    const list = state.history;
    if (list.length < 2) return '<p class="s">Not enough data yet for a chart.</p>';
    const x = (d) => daysBetween(list[0].date, d);
    const to = (v) => Number(shown(g, v).replaceAll(',', ''));
    const span = x(list.at(-1).date);
    return lineChart({
      lines: [{ main: true, points: list.map((p) => ({ x: x(p.date), y: to(p.value), label: short(p.date), text: `${shown(g, p.value)}` })) }],
      xTicks: [{ x: 0, label: short(list[0].date) }, ...(span ? [{ x: span, label: short(list.at(-1).date) }] : [])],
      reference: { y: to(g.target), label: 'Target' }, height: 160, count: 4, label: `${goalName(g)} over time`,
    });
  }

  function trend(g, state) {
    if (state.change === null) return 'Not enough data yet';
    if (!state.change) return 'No change in 4 weeks';
    const size = g.kind === 'weight' ? shownWeight(Math.abs(state.change), unitOfBody()) : Math.abs(state.change).toLocaleString('en-US');
    return `${state.change > 0 ? 'Up' : 'Down'} ${size} in 4 weeks`;
  }

  function goalCard(g) {
    const state = goalState(g, ctx.S, byId, todayIso());
    const habit = GOAL_KINDS[g.kind].habit;
    const unit = esc(unitFor(g));
    const late = g.kind === 'weight' && g.targetDate ? goalProgress({ targetWeight: g.target, targetDate: g.targetDate, setAt: g.setAt }, ctx.S.body, todayIso()).weight.tooFast : null;
    const estimate = state.eta ? `Estimate: around ${date(state.eta)} if the recent pace holds. Not a promise.`
      : habit || state.reached ? '' : 'Not enough data yet to estimate a date.';
    return `<div class="c goals-item" id="${esc(g.id)}"><div class="r"><h3 style="overflow-wrap:anywhere">${esc(goalName(g))}</h3>${state.reached ? '<span class="badge">Reached</span>' : state.percent === null ? '' : `<span class="s tn">${state.percent}%</span>`}</div>
      <p class="s">${habit ? 'When set' : 'Start'} ${shown(g, state.start)} · ${habit ? 'Last 7 days' : 'Now'} <b style="color:var(--ink)">${shown(g, state.now)}</b> · Target ${shown(g, g.target)} ${unit}</p>
      ${state.percent === null ? '<p class="s">Not enough data yet</p>' : bar(state.percent)}
      <div class="r" role="group" aria-label="Milestones" style="gap:4px">${state.milestones.map((m) => `<span class="badge ${m.done ? '' : 'flat'}" style="flex:1;text-align:center;font-size:.81rem" aria-label="${m.at}% ${m.done ? 'reached' : 'not yet'}">${m.at}%</span>`).join('')}</div>
      <p class="s">Trend: ${trend(g, state)}${g.targetDate ? ` · By ${date(g.targetDate)}` : ''}</p>
      ${estimate ? `<p class="s">${estimate}</p>` : ''}
      ${late ? `<p class="why">That pace means losing more than 1% of your weight each week. About ${shownWeight(late.suggest, unitOfBody())} ${unit} by then is more realistic.</p>` : ''}
      <details data-key="goals-item-${esc(g.id)}"><summary>History and changes</summary><div style="display:grid;gap:8px">${goalChart(g, state)}
        <h3>Target changes</h3>${(g.history || []).slice().reverse().map((h) => `<div class="r"><span class="s">${date(h.at)}</span><span class="tn">${shown(g, h.target)} ${unit}</span></div>`).join('')}
        <div class="chips"><button data-do="goals.edit:${esc(g.id)}">Change target</button><button data-do="goals.archive:${esc(g.id)}">Archive</button></div></div></details></div>`;
  }

  function goalSheet() {
    const d = draft;
    const kind = GOAL_KINDS[d.kind];
    const series = kind.exercise ? allSeries(ctx.S.sessions, ctx.S.sets, byId) : null;
    const moves = kind.exercise ? Object.values(byId).filter((e) => (d.kind === 'lift' ? e.unit === 'lb' : ['lb', 'bw', 'sec'].includes(e.unit)))
      .sort((a, b) => Number(series.has(b.id)) - Number(series.has(a.id)) || a.name.localeCompare(b.name)) : [];
    if (kind.exercise && !moves.some((e) => e.id === d.exId)) d.exId = moves[0].id;
    return `<h2>${d.id ? 'Change goal' : 'Add a goal'}</h2>
      ${d.id ? `<p><b>${esc(goalName(d))}</b></p>` : `<label class="f"><span>Goal</span><select data-change="goals.kind" aria-label="Goal" style="max-width:220px">${Object.entries(GOAL_KINDS).map(([k, v]) => `<option value="${k}" ${k === d.kind ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      ${kind.exercise ? `<label class="f"><span>Exercise</span><select data-change="goals.exercise" aria-label="Exercise" style="max-width:220px">${moves.map((e) => `<option value="${e.id}" ${e.id === d.exId ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>` : ''}`}
      <label class="f"><span>Target (${esc(unitFor(d))})</span><input id="goals-target" type="text" inputmode="decimal" step="any" value="${esc(d.target)}"></label>
      <label class="f"><span>Date (optional)</span><input id="goals-date" type="date" min="${addDays(todayIso(), 1)}" value="${esc(d.targetDate)}"></label>
      ${d.kind === 'weight' || d.kind === 'waist' ? '<p class="s">Your main goal is the one the app uses for workouts and calories.</p>' : ''}
      <p class="why" id="goals-item-error" role="alert"></p><button class="go" data-do="goals.add">Save</button>`;
  }
  const keepDraft = () => { draft.target = document.getElementById('goals-target').value; draft.targetDate = document.getElementById('goals-date').value; };

  ctx.addView('goals', () => {
    const g = goals();
    const p = g && goalProgress(g, ctx.S.body, todayIso());
    const done = items(true);
    return `${backHeader('Goals')}<div class="in" style="padding-top:8px">
      ${g ? `<div class="c" id="goals-card"><h2 style="overflow-wrap:anywhere">${esc(g.reason || 'Your goal')}</h2>
      ${g.targetDate ? countdown(g, p.daysLeft) : ''}${goalBlocks(p, g)}
      <details data-key="goals-edit"><summary>Change goal</summary>${form(g)}<button class="link" data-do="goals.remove">Remove goal</button></details></div>`
    : `<div class="c" id="goals-card"><h2>Set a goal</h2>${form(g)}</div>`}
      ${items(false).map(goalCard).join('')}
      <button class="ghost" data-do="goals.new">${icon('plus', 20)} Add a goal</button>
      ${done.length ? `<div class="c" style="padding-block:4px"><details data-key="goals-archive"><summary>Archived goals (${done.length})</summary>${done.map((x) => `<div class="r" style="border-top:1px solid var(--border);padding:8px 0"><span>${esc(goalName(x))}<br><span class="s">Target ${shown(x, x.target)} ${esc(unitFor(x))}</span></span><button data-do="goals.restore:${esc(x.id)}">Restore</button></div>`).join('')}</details></div>` : ''}</div>`;
  });

  // A way in from Progress.
  ctx.addCard('progress', 1, () => {
    const g = goals();
    const count = items(false).length + (g ? 1 : 0);
    return `<div class="c" style="padding-block:4px"><button class="item" id="goals-row" data-do="goals.page">${icon('target', 24)}<span class="grow"><b>Goals</b><br><span class="s">${count ? `${count} active` : 'Set your first goal'}</span></span>${icon('chevron-right', 20)}</button></div>`;
  });

  ctx.addCard('today', 5, () => {
    const g = goals();
    if (!g?.targetDate) return '';
    const { daysLeft, weight: w } = goalProgress(g, ctx.S.body, todayIso());
    const when = daysLeft > 0 ? `${dayText(daysLeft)} to go` : daysLeft === 0 ? 'Today is the day' : 'Date passed';
    return `<button class="c" id="goals-countdown" data-do="goals.page" style="display:grid;gap:6px;padding:10px 14px;text-align:left;justify-content:stretch;font-weight:400;background:var(--surface)"><span class="r">${icon('target', 20)}<b style="flex:1;overflow-wrap:anywhere">${esc(g.reason || 'Your goal')}</b><span class="s tn">${when}</span></span>
      ${w && w.now !== null ? bar(w.percent) : ''}</button>`;
  });

  // ---------- weekly check-in ----------
  const planFor = (from) => ctx.S.plans.find((p) => p.startDate === from)
    || { startDate: from, days: Array(ctx.profile().daysPerWeek).fill(null) };

  const scale = (name, label, low, high, value) => `<label class="f"><span>${label}</span><select name="${name}" style="width:150px">
    <option value="">Pick one</option>${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${value === n ? 'selected' : ''}>${n}${n === 1 ? ` (${low})` : n === 5 ? ` (${high})` : ''}</option>`).join('')}</select></label>`;

  function checkinForm(from, r) {
    return `<form id="goals-checkin-${from}" onsubmit="return false" style="display:grid;gap:10px">
      ${scale('energy', 'Energy', 'low', 'high', r?.energy)}${scale('hunger', 'Hunger', 'low', 'high', r?.hunger)}${scale('stress', 'Stress', 'calm', 'high', r?.stress)}
      <label>What got in the way?<input type="text" name="blocker" maxlength="200" value="${esc(r?.blocker ?? '')}" ${FIELD}></label>
      <p class="why" id="goals-error-${from}" role="alert"></p>
      <button class="go" data-do="goals.checkin:${from}">Save check-in</button></form>`;
  }

  const line = (label, value) => `<div class="r"><span class="s" ${label.length < 20 ? 'style="flex:none"' : ''}>${label}</span><span style="text-align:right">${value ?? '<span class="s">Not enough data yet</span>'}</span></div>`;
  const gain = (c) => (c.weight ? `${signed(c.weight, 1)} lb` : c.unit === 'sec' ? `${signed(c.reps)} s` : `${signed(c.reps)} ${Math.abs(c.reps) === 1 ? 'rep' : 'reps'}`);

  function summaryLines(s) {
    return `${line('Workouts', `${s.workouts} of ${s.planned} planned`)}${line('Sets', s.sets || null)}
      ${line('Cardio', s.cardio ? `${s.cardio} min` : null)}
      ${line('Average weight', s.weight === null ? null : inUnit(s.weight))}
      ${line('Weight change', s.weightChange === null ? null : `${s.weightChange > 0 ? '+' : ''}${inUnit(s.weightChange)}`)}
      ${line('Average calories', s.kcal === null ? null : num(s.kcal))}
      ${line('Average protein', s.protein === null ? null : `${num(s.protein)} g`)}
      ${line('Sleep (1 to 5)', num(s.sleep, 1))}${line('Feel (1 to 5)', num(s.feel, 1))}
      ${line('Best lift gain', s.best ? `${esc(s.best.name)} ${gain(s.best)}` : null)}
      <p><b class="ok">Went well:</b> ${s.good ? esc(s.good) : '<span class="s">Not enough data yet</span>'}</p>
      <p><b class="why">Next focus:</b> ${esc(s.focus)}</p>`;
  }

  ctx.addCard('week', 20, () => {
    const start = ctx.profile().startDate;
    const today = todayIso();
    const index = weekIndexFor(start, today);
    const current = addDays(start, index * 7);
    const lastDay = today === addDays(current, 6);
    const saved = (from) => ctx.S.reports.find((r) => r.id === `checkin-${from}`);
    // A week can be checked in from its last day until the end of the next week.
    const open = [];
    const previous = addDays(current, -7);
    if (index > 0 && !(lastDay && saved(previous))) open.push(previous);
    if (lastDay) open.push(current);
    if (!open.length) return `<div class="c"><h3>Weekly check-in</h3><p class="s">Opens on ${date(addDays(current, 6))}, the last day of this week.</p></div>`;
    return open.map((from) => {
      const r = saved(from);
      return `<div class="c" id="goals-week-${from}"><h3>Check-in: ${date(from)} to ${date(addDays(from, 6))}</h3>
        ${r ? `${summaryLines(weekSummary(ctx.S, planFor(from), today))}${r.blocker ? `<p class="s" style="overflow-wrap:anywhere">In the way: ${esc(r.blocker)}</p>` : ''}
          <details data-key="goals-checkin-${from}"><summary>Change answers</summary>${checkinForm(from, r)}</details>` : checkinForm(from, r)}</div>`;
    }).join('');
  });

  // ---------- reports ----------
  const monthName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  function periodName(p) {
    const year = p.start.slice(0, 4);
    if (p.kind === 'month') return monthName(p.start);
    if (p.kind === 'quarter') return `Quarter ${Math.ceil(Number(p.start.slice(5, 7)) / 3)}, ${year}`;
    if (p.kind === 'half') return `${p.start.slice(5, 7) === '01' ? 'January to June' : 'July to December'} ${year}`;
    if (p.kind === 'year') return year;
    return `${date(p.start)} to ${date(p.end)}`;
  }
  const reportId = (p) => `report-${p.kind}-${p.start}`;
  const stored = (p) => ctx.S.reports.find((r) => r.id === reportId(p) && r.end === p.end);
  const current = (kind) => periodOf(kind, todayIso(), ctx.S, todayIso(), custom);
  const finished = (kind) => shiftPeriod(current(kind), -1, ctx.S);

  // A finished period is kept as it first looked. Returns false when there is nothing to keep.
  async function keep(p, seen) {
    const today = todayIso();
    if (p.kind === 'all' || p.end >= today) return false;
    const old = stored(p);
    if (old) {
      if (seen && !old.seen) await ctx.put('reports', { ...old, seen: true });
      return false;
    }
    const built = buildReport(ctx.S, p, today);
    if (built.empty) return false;
    await ctx.put('reports', { id: reportId(p), kind: p.kind, start: p.start, end: p.end, date: today, signature: logSignature(ctx.S, p.start, p.end), report: built, seen });
    return true;
  }

  // Once a day, after the app has loaded: save the reports for periods that have ended.
  let checked = '';
  ctx.addTick(() => {
    const today = todayIso();
    if (checked === today || !ctx.db || !ctx.S.reports || !ctx.kv('profile')?.startDate) return;
    checked = today;
    ctx.run(async () => {
      let saved = false;
      for (const kind of ['week', 'month', 'quarter', 'half', 'year']) saved = await keep(finished(kind), false) || saved;
      // Only Today shows the bell, so only Today is drawn again. Never over something being typed.
      if (saved && document.querySelector('[data-do="notices.open"]') && !document.activeElement?.matches('input, select, textarea')) ctx.render();
    });
  });

  ctx.noticeSources.push(() => ['week', 'month'].filter((kind) => stored(finished(kind))?.seen === false).map((kind) => {
    const p = finished(kind);
    return [`Your ${REPORT_KINDS[kind].toLowerCase()} report is ready`, periodName(p), `report.open:${kind}:last`];
  }));

  const reportRows = (list) => list.map(([label, value, delta]) => `<div class="r" style="align-items:flex-start"><span class="s">${esc(label)}</span><span style="text-align:right" class="tn">${value === null ? '<span class="s">Not enough data yet</span>' : esc(value)}${delta ? `<br><span class="s">${esc(delta)}</span>` : ''}</span></div>`).join('');
  const sectionCards = (built) => built.sections.map((x) => `<div class="c report-section"><h3>${esc(x.title)}</h3>${reportRows(x.rows)}${x.notes.map((n) => `<p class="s">${esc(n)}</p>`).join('')}</div>`).join('');

  function bars(title, list, key) {
    const max = Math.max(1, ...list.map((w) => w[key]));
    const step = 320 / list.length;
    const bars = list.map((w, i) => {
      const x = i * step + step / 2;
      const h = (w[key] / max) * 60;
      return `${h ? `<rect x="${x - 16}" y="${80 - h}" width="32" height="${h}" rx="4" fill="var(--accent)"/>` : ''}
        <text x="${x}" y="${74 - h}" fill="var(--ink)">${w[key]}</text><text x="${x}" y="98" fill="var(--faint)">${Number(w.from.slice(5, 7))}/${Number(w.from.slice(8))}</text>`;
    }).join('');
    return `<div><p class="s">${title}</p><svg viewBox="0 0 320 102" width="100%" role="img" aria-label="${title}: ${list.map((w) => `week of ${date(w.from)}, ${w[key]}`).join('; ')}" style="display:block;font:13px Figtree,system-ui,sans-serif" text-anchor="middle">
      <path d="M0 80.5H320" stroke="var(--line)"/>${bars}</svg></div>`;
  }

  const photo = (p, label) => (p.image?.startsWith('data:image/') ? `<figure style="margin:0"><img src="${esc(p.image)}" alt="${label} photo" style="width:100%;border-radius:10px;display:block"><figcaption class="s">${date(p.date)}</figcaption></figure>` : '');
  // Extras of the monthly report: weekly bars and the photos from either end of the month.
  function monthExtras(p, today) {
    const r = monthRecap(ctx.S, p.start.slice(0, 7), today);
    return `<div class="c" id="report-charts">${bars('Workouts each week', r.bars, 'workouts')}${bars('Cardio minutes each week', r.bars, 'cardio')}</div>
      ${r.photos ? `<div class="c" id="report-photos"><h3>Photos</h3><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${photo(r.photos[0], 'Earlier')}${photo(r.photos[1], 'Later')}</div></div>` : ''}`;
  }

  ctx.addView('report', () => {
    const p = report || current('month');
    const today = todayIso();
    const chips = `<div class="chips" role="group" aria-label="Report length">${Object.entries(REPORT_KINDS).map(([k]) => {
      const label = { week: 'Week', month: 'Month', quarter: 'Quarter', half: '6 months', year: 'Year', all: 'All', custom: 'Custom' }[k];
      return `<button class="${p.kind === k ? 'on' : ''}" aria-pressed="${p.kind === k}" style="flex:1 0 22%" data-do="report.open:${k}">${label}</button>`;
    }).join('')}</div>`;
    const dates = p.kind === 'custom' ? `<div class="c"><label class="f"><span>From</span><input id="report-from" type="date" max="${today}" value="${esc(custom.from)}"></label>
      <label class="f"><span>To</span><input id="report-to" type="date" max="${today}" value="${esc(custom.to)}"></label><p class="why" id="report-error" role="alert"></p><button data-do="report.custom">Show these dates</button></div>` : '';
    if (!p.start) return `${backHeader('Reports')}<div class="in" style="padding-top:8px">${chips}${dates}</div>`;
    const built = buildReport(ctx.S, p, today);
    const saved = built.soFar ? null : stored(p);
    const changed = saved && saved.signature !== logSignature(ctx.S, p.start, p.end);
    const next = shiftPeriod(p, 1, ctx.S);
    const earlier = p.kind === 'all' || p.kind === 'custom' ? [] : periodsWithData(ctx.S, p.kind, today).filter((x) => x.start !== p.start);
    const arrow = (dir, on) => `<button class="icon" data-do="report.step:${dir}" aria-label="${dir < 0 ? 'Previous' : 'Next'} period" ${on ? '' : 'disabled'}>${icon(dir < 0 ? 'chevron-left' : 'chevron-right', 24)}</button>`;
    return `${backHeader(`${REPORT_KINDS[p.kind]} report`)}<div class="in" style="padding-top:8px">${chips}${dates}
      <div class="r">${arrow(-1, p.kind !== 'all')}<h2 id="report-period" style="margin:0;text-align:center">${esc(periodName(p))}</h2>${arrow(1, next && next.start <= today)}</div>
      ${built.soFar && p.kind !== 'all' ? '<p class="s">This period is not over yet, so totals are not complete.</p>' : ''}
      ${p.kind === 'all' ? '' : `<p class="s">Small numbers are the change from the ${built.soFar ? 'same days of the ' : ''}period before.</p>`}
      ${changed ? '<p class="why" id="report-changed">Your logs changed after this report was first saved. These are the new numbers.</p>' : ''}
      ${built.empty ? '<div class="c"><p class="s">Not enough data yet. Nothing was logged in this period.</p></div>' : `${sectionCards(built)}${p.kind === 'month' ? monthExtras(p, today) : ''}
      <button class="go" data-do="report.export">${icon('download', 20)} Save as a text file</button>`}
      ${changed ? `<div class="c" style="padding-block:4px"><details data-key="report-first"><summary>First saved version, ${date(saved.date)}</summary><div class="in" style="padding:0">${sectionCards(saved.report)}</div></details></div>` : ''}
      ${earlier.length ? `<div class="c" style="padding-block:4px"><details data-key="report-earlier-${p.kind}"><summary>Other periods with data</summary><div>${earlier.slice(0, 60).map((x) => `<button class="item report-past" data-do="report.show:${x.start}"><span class="grow">${esc(periodName(x))}</span>${icon('chevron-right', 20)}</button>`).join('')}</div></details></div>` : ''}</div>`;
  });

  async function show(p) {
    report = p;
    if (p.start) await keep(p, true);
    ctx.render(true);
  }

  // ---------- actions ----------
  const close = (key) => document.querySelector(`details[data-key="${key}"]`)?.removeAttribute('open');
  let armed = false;

  ctx.addActions({
    'goals.page': () => ctx.go('goals'),
    'goals.new'() { draft = { id: null, kind: 'weight', exId: null, target: '', targetDate: '' }; openSheet(goalSheet); },
    'goals.edit'(id) {
      const g = ctx.S.goalItems.find((x) => x.id === id);
      draft = { id, kind: g.kind, exId: g.exId, target: g.kind === 'weight' ? shownWeight(g.target, unitOfBody()) : g.target, targetDate: g.targetDate || '' };
      openSheet(goalSheet);
    },
    async 'goals.add'() {
      keepDraft();
      const kind = GOAL_KINDS[draft.kind];
      const typed = draft.target === '' ? NaN : Number(draft.target);
      const target = draft.kind === 'weight' ? toLb(typed, unitOfBody()) : typed;
      const old = ctx.S.goalItems.find((g) => g.id === draft.id);
      const error = (text) => { document.getElementById('goals-item-error').textContent = text; };
      const limit = (v) => (draft.kind === 'weight' ? shownWeight(v, unitOfBody(), 0) : v);
      if (!(target >= kind.min && target <= kind.max)) return error(`Enter a target from ${limit(kind.min)} to ${limit(kind.max)} ${unitFor(draft)}.`);
      if (draft.targetDate && draft.targetDate <= todayIso() && draft.targetDate !== old?.targetDate) return error('Pick a date after today.');
      const today = todayIso();
      const next = old
        ? { ...old, target, targetDate: draft.targetDate || null, history: old.target === target ? old.history : [...(old.history || []), { at: today, target }] }
        : { id: `goal-${Date.now()}-${ctx.S.goalItems.length}`, kind: draft.kind, target, unit: kind.unit, exId: kind.exercise ? draft.exId : null, targetDate: draft.targetDate || null, setAt: today, archived: false, history: [{ at: today, target }] };
      if (!old) next.start = goalValue(next, ctx.S, byId, today);
      await ctx.put('goalItems', next);
      ctx.closeSheet();
      ctx.render();
    },
    async 'goals.archive'(id) { await ctx.put('goalItems', { ...ctx.S.goalItems.find((g) => g.id === id), archived: true }); ctx.render(); },
    async 'goals.restore'(id) { await ctx.put('goalItems', { ...ctx.S.goalItems.find((g) => g.id === id), archived: false }); ctx.render(); },
    async 'report.open'(kind, which) {
      if (!REPORT_KINDS[kind]) return;
      ctx.go('report');
      await show(kind === 'custom' && !(custom.from && custom.to) ? { kind } : which === 'last' ? finished(kind) : current(kind));
    },
    async 'report.step'(dir) {
      const p = shiftPeriod(report, Number(dir), ctx.S);
      if (!p || p.start > todayIso()) return;
      if (p.kind === 'custom') custom = { from: p.start, to: p.end };
      await show(p);
    },
    async 'report.show'(start) { await show(periodOf(report.kind, start, ctx.S, todayIso())); },
    async 'report.custom'() {
      const from = document.getElementById('report-from').value;
      const to = document.getElementById('report-to').value;
      if (!from || !to || from > to || to > todayIso()) { document.getElementById('report-error').textContent = 'Pick a start date and a later end date, up to today.'; return; }
      custom = { from, to };
      await show(current('custom'));
    },
    'report.export'() {
      const text = reportText(buildReport(ctx.S, report, todayIso()), `FitApp ${REPORT_KINDS[report.kind].toLowerCase()} report`);
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      Object.assign(document.createElement('a'), { href: url, download: `fitapp-${report.kind}-${report.start}.txt` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    },
    async 'goals.save'() {
      const f = new FormData(document.getElementById('goals-form'));
      const error = (text) => { document.getElementById('goals-error').textContent = text; };
      const number = (name) => (f.get(name) === '' ? null : Number(f.get(name)));
      const next = { targetDate: f.get('targetDate') || null, targetWeight: number('targetWeight'), targetWaist: number('targetWaist'), reason: f.get('reason').trim() };
      const old = goals();
      if (!next.targetDate && !next.targetWeight && !next.targetWaist) return error('Add a date, a weight or a waist size first.');
      if (next.targetDate && next.targetDate <= todayIso() && next.targetDate !== old?.targetDate) return error('Pick a date after today.');
      if (next.targetWeight !== null) {
        const u = unitOfBody();
        // The same number on screen keeps the exact saved target.
        next.targetWeight = old?.targetWeight && String(next.targetWeight) === shownWeight(old.targetWeight, u) ? old.targetWeight : toLb(next.targetWeight, u);
        if (!(next.targetWeight >= 50 && next.targetWeight <= 700)) return error(`Enter a weight from ${u === 'kg' ? '23 to 317 kg' : '50 to 700 lb'}.`);
      }
      if (next.targetWaist !== null && !(next.targetWaist >= 15 && next.targetWaist <= 100)) return error('Enter a waist from 15 to 100 inches.');
      // Progress restarts only when a target number changes.
      const same = old && old.targetWeight === next.targetWeight && old.targetWaist === next.targetWaist;
      await ctx.setKv('goals', { ...next, setAt: same ? old.setAt : todayIso() });
      close('goals-edit');
      ctx.notify('Goal saved.');
      ctx.render(true);
    },
    async 'goals.remove'() {
      const button = document.querySelector('[data-do="goals.remove"]');
      if (!armed || button.textContent === 'Remove goal') {
        armed = true;
        button.textContent = 'Tap again to remove';
        return;
      }
      armed = false;
      await ctx.setKv('goals', null);
      ctx.render(true);
    },
    async 'goals.checkin'(from) {
      const f = new FormData(document.getElementById(`goals-checkin-${from}`));
      const [energy, hunger, stress] = ['energy', 'hunger', 'stress'].map((n) => Number(f.get(n)));
      if (!energy || !hunger || !stress) {
        document.getElementById(`goals-error-${from}`).textContent = 'Pick energy, hunger and stress first.';
        return;
      }
      await ctx.put('reports', { id: `checkin-${from}`, date: todayIso(), energy, hunger, stress, blocker: f.get('blocker').trim() });
      close(`goals-checkin-${from}`);
      ctx.render();
    },
  });
  ctx.addChanges({
    'goals.kind'(_, input) { keepDraft(); draft.kind = input.value; draft.exId = null; draft.target = ''; redrawSheet(); },
    'goals.exercise'(_, input) { keepDraft(); draft.exId = input.value; redrawSheet(); },
  });
}
