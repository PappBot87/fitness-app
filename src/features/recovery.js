// The Recovery screen: watch data you imported, your daily check-in and today's suggestion.
import { todayIso, addDays } from '../generator.js';
import { healthSignal } from '../health.js';
import { suggestion } from '../readiness.js';
import { mergeDays, lastSync, STAGES } from '../garmin.js';
import { appHeader, segmented, icon, niceTicks } from '../ui/parts.js';
import { HEALTH } from './workout.js';

const STAGE = { awake: ['Awake', '#f59fe6'], rem: ['REM', '#b05cf5'], light: ['Light', '#a184f7'], deep: ['Deep', '#6217c9'] };
const PINK = '#f574c8';

// id, name, how to read it, what it needs
const METRICS = [
  ['sleepHours', 'Sleep', 'Wear the watch at night.'],
  ['sleep', 'Sleep stages', 'Wear the watch at night.'],
  ['restingHr', 'Resting heart rate', 'Wear it day and night.'],
  ['steps', 'Steps', 'Wear it during the day.'],
  ['stepsHourly', 'Hourly steps', 'Needs step times, not only the day total.'],
  ['hrv', 'Heart rate variability', 'Several nights of wear.'],
  ['stress', 'Stress', 'Wear it during the day.'],
  ['bodyBattery', 'Body Battery', 'Wear it day and night.'],
  ['activeKcal', 'Active calories', 'Wear it during the day.'],
  ['intensityMinutes', 'Intensity minutes', 'Wear it while active.'],
  ['vo2max', 'VO2 max', 'A recorded walk or run with heart rate.'],
  ['respiration', 'Breathing rate', 'Wear it at night.'],
  ['spo2', 'Blood oxygen', 'Must be switched on at the watch.'],
  ['floors', 'Floors climbed', 'Wear it during the day.'],
];
const MORE = [
  ['hrv', 'HRV', (v) => `${Math.round(v)} ms`], ['stress', 'Stress', (v) => `${Math.round(v)} of 100`],
  ['bodyBattery', 'Body Battery', (v) => `${v.low ?? '–'} to ${v.high ?? '–'}`], ['activeKcal', 'Active calories', (v) => `${Math.round(v).toLocaleString('en-US')} kcal`],
  ['intensityMinutes', 'Intensity minutes', (v) => `${Math.round(v)} min`], ['vo2max', 'VO2 max', (v) => `${Math.round(v)}`],
  ['respiration', 'Breathing rate', (v) => `${Math.round(v)} a minute`], ['spo2', 'Blood oxygen', (v) => `${Math.round(v)}%`], ['floors', 'Floors climbed', (v) => `${Math.round(v)}`],
];

// Our own five faces, one family: same circle and eyes, only the brows and mouth change.
const MOUTHS = [
  '<path d="M13 28q7-7 14 0"/><path d="m11 13 6 3M29 13l-6 3"/>',
  '<path d="M14 27q6-4.5 12 0"/>',
  '<path d="M14 26h12"/>',
  '<path d="M13 24q7 7 14 0"/>',
  '<path d="M12 23h16q-1 8-8 8t-8-8z"/>',
];
const FACE_NAMES = ['Very bad', 'Bad', 'Okay', 'Good', 'Great'];
const face = (i, on) => `<svg width="42" height="42" viewBox="0 0 40 40" fill="none" stroke="${on ? '#1b0b2e' : 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${on ? '' : '<circle cx="20" cy="20" r="18"/>'}<path d="M14 17v.5M26 17v.5" stroke-width="3.4"/>${MOUTHS[i]}</svg>`;

const WATCH = `<svg width="84" height="95" viewBox="0 0 92 104" aria-hidden="true">
  <defs><linearGradient id="hw-case" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6a6a76"/><stop offset=".5" stop-color="#26262e"/><stop offset="1" stop-color="#4b4b57"/></linearGradient>
  <linearGradient id="hw-arc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#df91f5"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs>
  <path d="M27 22 31 3h30l4 19M27 82l4 19h30l4-19" fill="#1c1c23" stroke="#3b3b46"/>
  <path d="M81 40h4v9h-4M81 57h4v9h-4" fill="none" stroke="#6a6a76" stroke-width="2"/>
  <circle cx="46" cy="52" r="36" fill="url(#hw-case)"/><circle cx="46" cy="52" r="31" fill="#08080b" stroke="#000"/>
  <path d="M46 27a25 25 0 0 1 23 34M58 74a25 25 0 0 1-35-27" fill="none" stroke="url(#hw-arc)" stroke-width="2.500" stroke-linecap="round"/>
  <path d="M46 52V38M46 52l10 6" stroke="#fafafa" stroke-width="2.500" stroke-linecap="round"/><circle cx="46" cy="52" r="2.500" fill="#c98cf9"/></svg>`;

const has = (v) => v !== null && v !== undefined;
const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${String(Math.round(min) % 60).padStart(2, '0')}m` : `${Math.round(min)}m`);
const hours = (h) => hm(Math.round(h * 60));
const shortDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const dayNumber = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 864e5);
const quiet = (text) => `<p class="s">${text}</p>`;
let chartId = 0;

// A line over calendar days. A missing day leaves a gap, so nothing is filled in.
function trendChart(points, from, to, { color = PINK, label = '', height = 72, format = (v) => v } = {}) {
  const ys = points.map((p) => p.y);
  const ticks = niceTicks(Math.min(...ys) - 2, Math.max(...ys) + 2, 4);
  const [lo, hi] = [ticks[0], ticks.at(-1)];
  const [x0, x1] = [dayNumber(from), dayNumber(to)];
  const X = (iso) => +(32 + ((dayNumber(iso) - x0) / Math.max(1, x1 - x0)) * 308).toFixed(1);
  const Y = (v) => +(height - 6 - ((v - lo) / (hi - lo)) * (height - 14)).toFixed(1);
  const runs = [];
  for (const p of points) {
    const last = runs.at(-1);
    if (last && dayNumber(p.date) - dayNumber(last.at(-1).date) === 1) last.push(p);
    else runs.push([p]);
  }
  const line = (run) => run.map((p, i) => `${i ? 'L' : 'M'}${X(p.date)} ${Y(p.y)}`).join('');
  const id = `hc${chartId++}`;
  const last = points.at(-1);
  return `<svg class="chart" viewBox="0 0 352 ${height}" role="img" aria-label="${label}">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".45"/><stop offset="1" stop-color="${color}" stop-opacity=".04"/></linearGradient></defs>
    ${ticks.map((v) => `<path d="M32 ${Y(v)}H340" stroke="#fff" stroke-opacity=".08"/><text x="20" y="${Y(v) + 4}" text-anchor="end">${format(v)}</text>`).join('')}
    ${runs.map((run) => (run.length > 1 ? `<path d="${line(run)}L${X(run.at(-1).date)} ${height - 6}L${X(run[0].date)} ${height - 6}Z" fill="url(#${id})"/><path d="${line(run)}" fill="none" stroke="${color}" stroke-width="2.200" stroke-linejoin="round" stroke-linecap="round"/>` : `<circle cx="${X(run[0].date)}" cy="${Y(run[0].y)}" r="2" fill="${color}"/>`)).join('')}
    <circle cx="${X(last.date)}" cy="${Y(last.y)}" r="4.500" fill="#fff" stroke="${color}" stroke-width="3"/></svg>`;
}

// values: numbers, or null for no reading. labels: [[index, text]].
function barChart(values, labels, label) {
  const top = Math.max(1, ...values.filter(has));
  const step = 340 / values.length;
  const x = (i) => 6 + i * step;
  return `<svg class="chart" viewBox="0 0 352 90" role="img" aria-label="${label}"><path d="M6 68H346" stroke="#fff" stroke-opacity=".18"/>
    ${values.map((v, i) => { if (!(v > 0)) return ''; const h = Math.max(2, (v / top) * 64); return `<rect x="${(x(i) + step * 0.17).toFixed(1)}" y="${(68 - h).toFixed(1)}" width="${(step * 0.66).toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(2.5, step * 0.3).toFixed(1)}" fill="#b366f2"/>`; }).join('')}
    ${labels.map(([i, text]) => `<path d="M${(x(i) + step / 2).toFixed(1)} 68v5" stroke="#fff" stroke-opacity=".35"/><text x="${(x(i) + step / 2).toFixed(1)}" y="86" text-anchor="${x(i) < 20 ? 'start' : x(i) > 310 ? 'end' : 'middle'}">${text}</text>`).join('')}</svg>`;
}

function sleepBar(sleep) {
  const stages = sleep.stages?.length ? sleep.stages : null;
  let parts;
  if (stages) {
    const from = stages[0].start;
    const span = Math.max(...stages.map((s) => s.end)) - from;
    parts = stages.map((s) => [s.stage, ((s.start - from) / span) * 100, ((s.end - s.start) / span) * 100]);
  } else {
    const total = STAGES.reduce((n, s) => n + (sleep[s] || 0), 0);
    if (!total) return '';
    let left = 0;
    parts = STAGES.filter((s) => sleep[s] > 0).map((s) => { const w = (sleep[s] / total) * 100; left += w; return [s, left - w, w]; });
  }
  return `<div role="img" aria-label="${stages ? 'Sleep stages through the night' : 'Sleep stage totals'}" style="position:relative;height:30px;border-radius:7px;overflow:hidden;background:var(--track)">${parts.map(([s, l, w]) => `<i style="position:absolute;top:0;bottom:0;left:${l.toFixed(2)}%;width:${w.toFixed(2)}%;background:${STAGE[s]?.[1]}"></i>`).join('')}</div>`;
}

// Minutes per stage: the totals, or added up from the stage times.
function stageMinutes(sleep) {
  const out = {};
  for (const s of STAGES) {
    const timed = sleep.stages?.filter((x) => x.stage === s);
    out[s] = sleep[s] ?? (timed?.length ? timed.reduce((n, x) => n + (x.end - x.start) / 60000, 0) : null);
  }
  return out;
}

export default function setup(ctx) {
  let history = 'sleep';
  let range = 30;
  let message = '';
  let pasted = '';

  const todayRow = () => ctx.S.daily.find((d) => d.date === todayIso());
  const sorted = () => ctx.S.health.filter((r) => r.date <= todayIso()).sort((a, b) => a.date.localeCompare(b.date));
  const latest = (test) => sorted().filter(test).at(-1);
  const series = (key, days) => {
    const from = addDays(todayIso(), 1 - days);
    return sorted().filter((r) => r.date >= from && has(r[key])).map((r) => ({ date: r.date, y: r[key] }));
  };
  const when = (row) => (row.date === todayIso() ? '' : `<span class="s" style="font-weight:400"> ${shortDate(row.date)}</span>`);

  function syncText(at) {
    if (at === null) return 'Not connected';
    const d = new Date(at);
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return todayIso(d) === todayIso() ? `Synced ${time}` : `Synced ${shortDate(todayIso(d))}, ${time}`;
  }
  // Green only for a real sync in the last two days; older is amber; never imported is grey.
  const dot = (at) => `<i aria-hidden="true" style="flex:none;width:12px;height:12px;border-radius:50%;background:${at === null ? 'var(--faint)' : Date.now() - at < 2 * 864e5 ? 'var(--ok)' : 'var(--warn)'}"></i>`;

  function device() {
    const info = ctx.kv('garmin');
    const at = lastSync(ctx.S.health, info);
    return `<button class="c" id="health-device" data-do="health.device" style="grid-template-columns:104px 1px 1fr auto;align-items:center;gap:16px;text-align:left;font-weight:400;padding:4px 14px;min-height:105px;justify-items:start">
      <span style="justify-self:center;display:block">${WATCH}</span><i style="width:1px;height:70px;background:var(--border)"></i>
      <span style="display:grid;gap:4px"><b style="font-size:1.4rem;font-weight:650">${ctx.esc(info?.device || 'Venu 4')}</b><span style="display:flex;align-items:center;gap:8px">${dot(at)}${syncText(at)}</span>${at === null ? '<span class="s">Tap to see what it needs.</span>' : ''}</span>
      ${icon('chevron-right', 24)}</button>`;
  }

  const metric = (id, kind, iconName, title, value, body, note = '') => `<button class="c" id="${id}" data-do="health.history:${kind}" style="text-align:left;justify-content:stretch;grid-template-columns:minmax(0,1fr);font-weight:400;gap:7px;padding:10px 14px">
    <span style="display:flex;align-items:center;gap:14px;min-height:28px">${icon(iconName, 25)}<b style="font-size:1.06rem;flex:1">${title}${note ? ` <span class="s" style="font-weight:400;font-size:.7rem">${note}</span>` : ''}</b><b class="tn" style="font-size:1.4rem;font-weight:650;white-space:nowrap">${value}</b>${icon('chevron-right', 20)}</span>${body}</button>`;

  function sleepCard() {
    const row = latest((r) => has(r.sleepHours) || r.sleep);
    if (!row) return metric('health-sleep', 'sleep', 'bed', 'Sleep', '', quiet('No sleep data yet.'));
    const s = row.sleep || {};
    const m = stageMinutes(s);
    const total = row.sleepHours ?? (['rem', 'light', 'deep'].every((k) => has(m[k])) ? (m.rem + m.light + m.deep) / 60 : null);
    const bar = sleepBar(s);
    const legend = STAGES.filter((k) => has(m[k])).map((k) => `<span style="display:flex;align-items:center;gap:4px;white-space:nowrap"><i style="width:10px;height:10px;border-radius:3px;background:${STAGE[k][1]}"></i>${STAGE[k][0]} ${hm(m[k])}</span>`).join('');
    const body = bar ? `${bar}<span style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 6px;font-size:.66rem">${legend}</span>` : quiet('No sleep stages received.');
    return metric('health-sleep', 'sleep', 'bed', 'Sleep', `${has(total) ? hours(total) : '–'}${when(row)}`, body, bar ? (s.stages?.length ? 'by time' : 'totals only') : '');
  }

  function heartCard() {
    const points = series('restingHr', 30);
    const row = latest((r) => has(r.restingHr));
    const body = points.length ? trendChart(points, addDays(todayIso(), -29), points.at(-1).date, { label: 'Resting heart rate, last 30 days' }) : quiet(row ? 'No readings in the last 30 days.' : 'No heart rate data yet.');
    return metric('health-rhr', 'rhr', 'heart', 'Resting heart rate', row ? `${Math.round(row.restingHr)} bpm${when(row)}` : '', body);
  }

  function stepsCard() {
    const row = latest((r) => has(r.steps) || r.stepsHourly);
    if (!row) return metric('health-steps', 'steps', 'footprints', 'Steps', '', quiet('No step data yet.'));
    const total = row.steps ?? row.stepsHourly.reduce((n, v) => n + (v || 0), 0);
    let body;
    if (row.stepsHourly) body = barChart(row.stepsHourly, [[0, '12 AM'], [6, '6 AM'], [12, '12 PM'], [18, '6 PM']], 'Steps each hour');
    else {
      const days = Array.from({ length: 14 }, (_, i) => addDays(row.date, i - 13));
      const by = Object.fromEntries(ctx.S.health.map((r) => [r.date, r.steps]));
      body = `${barChart(days.map((d) => by[d] ?? null), [[0, shortDate(days[0])], [13, shortDate(days[13])]], 'Steps each day')}<span class="s" style="font-size:.72rem">Daily totals. No hourly steps received.</span>`;
    }
    return metric('health-steps', 'steps', 'footprints', 'Steps', `${total.toLocaleString('en-US')}${when(row)}`, body);
  }

  function moreCard() {
    const rows = MORE.map(([key, name, format]) => {
      const row = latest((r) => has(r[key]));
      return row ? `<div class="r" style="min-height:36px"><span>${name}</span><span class="tn"><b>${ctx.esc(format(row[key]))}</b> <span class="s">${shortDate(row.date)}</span></span></div>` : '';
    }).join('');
    return rows ? `<div class="c" id="health-more" style="padding-block:4px"><details data-key="health-more"><summary>More watch metrics</summary>${rows}<p class="s">Stress and Body Battery are Garmin's own scores.</p></details></div>` : '';
  }

  function checkin() {
    const d = todayRow();
    const scale = (field, label, hint, values) => `<p class="s">${label}${hint ? `. ${hint}` : ''}</p><div class="chips" role="group" aria-label="${label}">${values.map(([v, l]) => `<button class="${d?.[field] === v ? 'on' : ''}" aria-pressed="${d?.[field] === v}" data-do="health.rate:${field}:${v}">${l}</button>`).join('')}</div>`;
    const five = [1, 2, 3, 4, 5].map((v) => [v, v]);
    return `<div class="c" id="health-checkin" style="gap:12px"><span style="display:flex;align-items:center;gap:14px">${icon('smile', 26)}<h3>How do you feel?</h3></span>
      <div class="faces" role="group" aria-label="How do you feel?">${FACE_NAMES.map((name, i) => `<button class="${d?.feel === i + 1 ? 'on' : ''}" aria-pressed="${d?.feel === i + 1}" aria-label="${name}" data-do="health.rate:feel:${i + 1}">${face(i, d?.feel === i + 1)}</button>`).join('')}</div>
      <details data-key="health-checkin"><summary>More about today</summary><div class="in" style="padding:0">
      ${scale('sleep', 'Sleep quality', '1 is bad, 5 is great', five)}
      ${scale('energy', 'Energy', '1 is low, 5 is high', five)}
      ${scale('mood', 'Mood', '1 is low, 5 is great', five)}
      ${scale('fatigue', 'Fatigue', '1 is none, 5 is a lot', five)}
      ${scale('soreness', 'Muscle soreness', '1 is none, 5 is a lot', five)}
      ${scale('shoulder', 'Shoulder discomfort', '', [[0, 'None'], [1, 'Mild'], [2, 'Moderate'], [3, 'Bad']])}
      </div></details><p class="s">These are your own answers, not watch data. They save as you tap.</p></div>`;
  }

  function advice() {
    const d = todayRow();
    const r = suggestion(d, healthSignal(ctx.S.health, todayIso()));
    const list = (title, items) => (items.length ? `<p class="s"><b>${title}</b></p><ul class="s">${items.map((t) => `<li>${ctx.esc(t)}</li>`).join('')}</ul>` : '');
    const mode = (v, label) => `<button class="${d?.mode === v ? 'on' : ''}" aria-pressed="${d?.mode === v}" data-do="training.mode:${v}">${label}</button>`;
    const after = d?.mode === 'lighter' ? (ctx.active() ? 'Your open workout is not changed.' : 'A workout you start today gets 1 set less per main lift and about 10% less weight.') : '';
    return `<div class="c" id="health-advice"><p class="s">Recovery suggestion, worked out by FitApp</p>
      <div role="status"><h3 class="${r.level === 'go' ? 'ok' : ''}">${r.title}</h3></div>${r.text ? `<p>${r.text}</p>` : ''}
      ${r.shoulder ? `<p class="why"><b>Your shoulder:</b> ${r.shoulder}</p>` : ''}
      ${list('From your answers', r.you)}${list('From your watch, against your own normal', r.watch)}
      ${r.missing.map((t) => quiet(t)).join('')}
      <div class="chips">${mode('planned', 'Go as planned')}${mode('lighter', 'Go lighter')}</div>${after ? quiet(after) : ''}</div>`;
  }

  ctx.addView('health', () => `${appHeader()}<div class="in"><h1 style="font-size:2.35rem;margin:2px 0">Recovery</h1>
    ${device()}${sleepCard()}${heartCard()}${stepsCard()}${checkin()}${moreCard()}${advice()}${ctx.slot('health')}${HEALTH}</div>`);

  // ---------- sheets ----------
  function deviceSheet() {
    const info = ctx.kv('garmin');
    const at = lastSync(ctx.S.health, info);
    const state = (key) => {
      if (at === null) return 'Not connected yet';
      const got = info?.fields ? info.fields.includes(key) : ctx.S.health.some((r) => has(r[key]));
      return got ? 'Received' : 'Not in this import';
    };
    return `<h2>${ctx.esc(info?.device || 'Venu 4')}</h2>
      <p style="display:flex;align-items:center;gap:8px">${dot(at)}${syncText(at)}</p>
      <p class="s">Last sync: ${at === null ? 'never' : `${ctx.esc(ctx.prettyDate(todayIso(new Date(at))))}${info?.accepted != null ? `, ${ctx.esc(info.accepted)} days read${info.skipped ? `, ${ctx.esc(info.skipped)} skipped` : ''}` : ''}`}.</p>
      <p class="s">Sources: watch data you import here, and your own check-in answers. Nothing is sent anywhere.</p>
      <p class="s">FitApp cannot fetch from Garmin by itself yet. That needs your watch synced to Garmin Connect and a helper that is not set up. For now you can import a FitApp watch file.</p>
      <label class="btn">${icon('upload', 20)} Import a file<input type="file" accept="application/json,.json" data-change="health.file" hidden></label>
      <label class="s">Or paste the watch data<textarea id="health-paste" class="wide" data-change="health.typed" placeholder='{"app":"fitapp-garmin", …}'>${ctx.esc(pasted)}</textarea></label>
      <button data-do="health.paste">Import pasted data</button>
      ${message ? `<p class="why" role="status">${ctx.esc(message)}</p>` : ''}
      <h3>What can come from the watch</h3><div id="health-metrics">${METRICS.map(([key, name, need]) => `<div class="r" style="min-height:46px;border-top:1px solid var(--border)"><span>${name}<br><span class="s">${need}</span></span><span class="s" style="text-align:right;flex:none">${state(key)}</span></div>`).join('')}</div>
      <button data-do="sheet.close">Close</button>`;
  }

  function historySheet() {
    const [title, key, unit, show] = { sleep: ['Sleep', 'sleepHours', 'hours', hours], rhr: ['Resting heart rate', 'restingHr', 'bpm', (v) => `${Math.round(v)} bpm`], steps: ['Steps', 'steps', 'steps', (v) => Math.round(v).toLocaleString('en-US')] }[history];
    const points = series(key, range);
    const from = addDays(todayIso(), 1 - range);
    let chart = quiet('Not enough data yet.');
    if (points.length) {
      if (history === 'steps') {
        const by = Object.fromEntries(points.map((p) => [p.date, p.y]));
        chart = barChart(Array.from({ length: range }, (_, i) => by[addDays(from, i)] ?? null), [[0, shortDate(from)], [range - 1, shortDate(todayIso())]], `Steps, last ${range} days`);
      } else chart = `${trendChart(points, from, todayIso(), { color: history === 'rhr' ? PINK : '#b366f2', height: 170, label: `${title}, last ${range} days` })}<div class="r s"><span>${shortDate(from)}</span><span>${unit}</span><span>${shortDate(todayIso())}</span></div>`;
    }
    const average = points.length ? points.reduce((n, p) => n + p.y, 0) / points.length : null;
    return `<h2>${title}</h2>${segmented('health.range', [['7', '7 days'], ['30', '30 days'], ['90', '90 days']], String(range), 'Range')}${chart}
      ${points.length ? `<p class="s">Average ${show(average)} over ${points.length} ${points.length === 1 ? 'day' : 'days'} with data.</p>` : ''}
      <button data-do="sheet.close">Close</button>`;
  }

  // ---------- import ----------
  const counts = ({ accepted, skipped, problems }) => ({ accepted, skipped, problems });
  async function importData(input) {
    let payload = input;
    if (typeof input === 'string') {
      try { payload = JSON.parse(input); } catch { return { accepted: 0, skipped: 0, problems: ['That is not complete watch data. Nothing was changed.'] }; }
    }
    const result = mergeDays(ctx.S.health, payload);
    if (!result.accepted) return counts(result);
    for (const row of result.rows) await ctx.db.put('health', row);
    const old = ctx.kv('garmin');
    const newest = old?.syncedAt > result.syncedAt ? old.syncedAt : result.syncedAt;
    await ctx.setKv('garmin', { device: result.device || old?.device || '', syncedAt: newest, importedAt: new Date().toISOString(), fields: result.fields, accepted: result.accepted, skipped: result.skipped });
    return counts(result);
  }
  async function fromSheet(text) {
    const r = await importData(text);
    message = r.accepted ? `Imported ${r.accepted} ${r.accepted === 1 ? 'day' : 'days'}${r.skipped ? `, skipped ${r.skipped}` : ''}.${r.problems.length ? ` Check: ${r.problems.slice(0, 3).join('; ')}.` : ''}` : r.problems[0];
    pasted = r.accepted ? '' : text.length > 20000 ? '' : text;
    ctx.render();
  }

  // For a future Android bridge. Returns a promise of {accepted, skipped, problems}.
  window.fitappGarminImport = (payload) => new Promise((resolve, reject) => {
    ctx.run(async () => {
      try {
        // The bridge may call before the saved data has loaded.
        for (let i = 0; !ctx.S.health; i++) {
          if (i > 200) throw new Error('The app is not ready.');
          await new Promise((r) => setTimeout(r, 50));
        }
        const out = await importData(payload);
        if (out.accepted) ctx.render();
        resolve(out);
      } catch (err) { reject(err); }
    });
  });

  const openDevice = () => { message = ''; pasted = ''; ctx.openSheet(deviceSheet); };
  ctx.addActions({
    'health.device': openDevice,
    async 'health.sync'() {
      await ctx.actions.go('health');
      const bridge = window.fitappGarmin?.sync;
      if (!bridge) return openDevice();
      // Not awaited: the bridge answers through fitappGarminImport, which waits its turn in the same queue.
      Promise.resolve().then(() => window.fitappGarmin.sync()).catch(() => { ctx.notify('The watch sync did not work. Your saved data is safe.'); ctx.render(true); });
    },
    'health.history'(kind) { history = kind; range = 30; ctx.openSheet(historySheet); },
    'health.range'(days) { range = Number(days); ctx.render(); },
    async 'health.paste'() {
      const text = document.getElementById('health-paste').value.trim();
      if (!text) { message = 'Paste the watch data first.'; return ctx.render(); }
      await fromSheet(text);
    },
    async 'health.rate'(field, value) {
      const date = todayIso();
      const v = Number(value);
      const also = field === 'soreness' ? { sore: v >= 4 } : field === 'shoulder' ? { pain: v } : {};
      await ctx.put('daily', { id: date, date, creatine: false, shake: false, sleep: null, feel: null, sore: false, ...todayRow(), [field]: v, ...also });
      ctx.render();
    },
  });
  ctx.addChanges({
    'health.typed'(_, input) { pasted = input.value; },
    async 'health.file'(_, input) {
      const file = input.files[0];
      if (!file) return;
      if (file.size > 5e6) { message = 'This file is too large.'; return ctx.render(); }
      await fromSheet(await file.text());
    },
  });
}
