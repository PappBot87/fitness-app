// The Progress screen: one lift over time, training summary and bests, with the editable logs folded away.
import { todayIso, addDays, daysBetween } from '../generator.js';
import { byId } from '../exercises.js';
import { appHeader, picker, lineChart, icon } from '../ui/parts.js';
import { openSheet } from '../ui/sheet.js';
import { currentWeight } from '../progression.js';
import { durationText } from '../workout-math.js';
import { RANGES, rangeBounds, allSeries, recentLifts, personalBests, stalls, trainingSummary } from '../performance.js';
import { plannedBetween } from '../reports.js';

// Makes a phone photo small enough to store: a JPEG data URL no bigger than maxSize on either side.
export async function shrinkImage(file, maxSize) {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; // see-through pictures would turn black as JPEG
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL('image/jpeg', 0.8);
}

const byDate = (a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0);
const UNIT = { lb: 'lb', bw: 'reps', sec: 's' };

export default function setup(ctx) {
  const { esc } = ctx;
  const nice = (date) => esc(ctx.prettyDate(date));
  const short = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  let range = 'month';
  let custom = { from: '', to: '' };
  let picked = null; // exercise id chosen in the picker
  let shown = null; // enlarged photo id
  let armed = null; // data-do of a delete button waiting for its second tap
  let workouts = 10; // past workouts listed

  // Tapping anything else cancels a waiting delete.
  document.addEventListener('click', (e) => {
    const spec = e.target.closest('[data-do]')?.dataset.do;
    if (!armed || spec === armed) return;
    const button = document.querySelector(`[data-do="${armed}"]`);
    if (button) button.textContent = 'Delete';
    armed = null;
  }, true);
  const deleteButton = (spec) => `<button class="link" data-do="${spec}">${armed === spec ? 'Tap again to delete' : 'Delete'}</button>`;

  const none = '<p class="s">Not enough data yet</p>';
  const line = (label, value) => `<div class="r"><span class="s">${label}</span><b class="tn">${value ?? '<span class="s">Not enough data yet</span>'}</b></div>`;
  const fold = (key, title, body) => `<div class="c" style="padding-block:4px"><details data-key="${key}"><summary>${title}</summary><div class="in" style="padding:0 0 10px">${body}</div></details></div>`;

  // ---------- range and lift ----------
  function ranges() {
    const main = ['week', 'month', '3m', 'year'];
    const other = !main.includes(range);
    const button = (v) => `<button class="${range === v ? 'on' : ''}" aria-pressed="${range === v}" style="min-height:44px" data-do="progress.range:${v}">${RANGES[v][0]}</button>`;
    const { from, to } = rangeBounds(range, todayIso(), custom);
    return `<div class="seg" role="group" aria-label="Time range">${main.map(button).join('')}<button class="${other ? 'on' : ''}" style="flex:none;width:44px;min-height:44px" aria-label="More ranges" data-do="progress.more">${icon('ellipsis-vertical', 20)}</button></div>
      ${other ? `<p class="s" id="progress-range" style="margin-top:-4px;text-align:center">${range === 'custom' ? `${esc(short(from))} to ${esc(short(to))}` : RANGES[range][0]}</p>` : ''}`;
  }

  const moreSheet = () => `<h2>More ranges</h2><button data-do="progress.range:6m">6 months</button><button data-do="progress.range:all">All time</button>
    <label class="f"><span>From</span><input id="progress-from" type="date" max="${todayIso()}" value="${esc(custom.from)}"></label>
    <label class="f"><span>To</span><input id="progress-to" type="date" max="${todayIso()}" value="${esc(custom.to)}"></label>
    <p class="why" id="progress-range-error" role="alert"></p><button class="go" data-do="progress.custom">Show these dates</button>`;

  function performance(series) {
    const ids = recentLifts(series);
    if (!ids.length) return '<div class="c"><p class="s">Not enough data yet. Finish a workout first.</p></div>';
    // Default: the latest workout's first weighted move, in the order you did them.
    const last = series.get(ids[0]).at(-1).id;
    const inLast = ids.filter((id) => series.get(id).at(-1).id === last);
    const order = ctx.S.sessions.find((s) => s.id === last)?.day?.exercises?.map((x) => x.exId) || [];
    const usual = order.find((id) => inLast.includes(id) && byId[id].unit === 'lb') || inLast.find((id) => byId[id].unit === 'lb') || ids[0];
    const exId = ids.includes(picked) ? picked : usual;
    const e = byId[exId];
    const unit = UNIT[e.unit];
    const all = series.get(exId);
    const { from, to } = rangeBounds(range, todayIso(), custom);
    const list = all.filter((w) => w.date >= from && w.date <= to);
    const now = list.at(-1) || all.at(-1);
    const change = list.length > 1 ? list.at(-1).value - list[0].value : null;
    const badge = change === null ? '' : `<span class="badge ${change > 0 ? '' : change < 0 ? 'down' : 'flat'}" id="progress-change">${change === 0 ? 'No change' : `${change > 0 ? '+' : ''}${Number(change.toFixed(2))} ${unit}`}</span>`;
    let chart = '<p class="s">Not enough data yet. The chart needs 2 workouts with this move in this range.</p>';
    if (list.length > 1) {
      const x = (date) => daysBetween(list[0].date, date);
      const span = x(list.at(-1).date);
      const count = Math.min(5, span + 1);
      const ticks = span ? Array.from({ length: count }, (_, i) => Math.round((i * span) / (count - 1))) : [0];
      const year = span > 320;
      chart = lineChart({ height: 184,
        lines: [{ main: true, points: list.map((w) => ({ x: x(w.date), y: w.value, label: short(w.date), text: `${w.value} ${unit}` })) }],
        xTicks: ticks.map((n) => { const d = addDays(list[0].date, n); return { x: n, label: year ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) : short(d) }; }),
        label: `${e.name}, top set per workout`,
      });
    }
    return `${picker('progress.lift', ids.map((id) => [id, byId[id].name]), exId, { label: 'Exercise', iconName: 'dumbbell' })}
      <div class="r" style="justify-content:flex-start;gap:16px" id="progress-now"><span class="big">${esc(now.value)} ${unit}</span>${badge}</div>
      ${list.length ? '' : `<p class="s" style="margin-top:-8px">Last done ${nice(now.date)}, before this range.</p>`}
      <div id="progress-chart">${chart}</div>`;
  }

  // The estimate sits below the real numbers and says that it is one.
  function estimate(series, id) {
    if (!id || byId[id].unit !== 'lb') return '';
    const { from, to } = rangeBounds(range, todayIso(), custom);
    const list = series.get(id).filter((w) => w.estimate !== null && w.date >= from && w.date <= to);
    const lbs = (w) => `${Math.round(w.estimate)} lb`;
    return fold('progress-estimate', 'Estimated one-rep max', `<p class="s">${esc(byId[id].name)}. An estimate of the most you could lift once, worked out from sets of 12 reps or fewer. It is not a tested number, and you do not need to test it.</p>
      ${list.length > 1 ? `${line('First in this range', lbs(list[0]))}${line('Latest', lbs(list.at(-1)))}${line('Highest', lbs(list.reduce((a, b) => (b.estimate > a.estimate ? b : a))))}` : none}
      <button data-do="history:${id}">${icon('history', 20)} Every workout</button>`);
  }

  function summary() {
    const today = todayIso();
    const bounds = rangeBounds(range, today, custom);
    const t = trainingSummary(ctx.S, byId, bounds.from, bounds.to);
    const half = (name, value, label) => `<div class="r" style="justify-content:flex-start;gap:14px">${icon(name, 34)}<div><b style="display:block;font-size:1.6rem;line-height:1.1" class="tn">${value}</b><span class="s">${label}</span></div></div>`;
    return `<div class="c" id="progress-summary"><h3>Training summary</h3>
      <div style="display:grid;grid-template-columns:1fr 1px 1fr;gap:14px">${half('calendar', t.workouts, t.workouts === 1 ? 'workout' : 'workouts')}<i style="background:var(--border)"></i>${half('clock', t.ms === null ? '–' : durationText(t.ms), 'training')}</div></div>`;
  }
  // Below the report button, so the main screen stays short.
  function numbers() {
    const today = todayIso();
    const bounds = rangeBounds(range, today, custom);
    const t = trainingSummary(ctx.S, byId, bounds.from, bounds.to);
    const planned = plannedBetween(ctx.S, bounds.from, bounds.to, today);
    const groups = t.groups.map(([name, sets]) => line(name, `${sets} ${sets === 1 ? 'set' : 'sets'}`)).join('');
    return `<div class="c" style="padding-block:4px"><details data-key="progress-numbers"><summary>More training numbers</summary><div style="display:grid;gap:8px;padding-bottom:8px">
        ${line('Total volume', t.volume === null ? null : `${t.volume.toLocaleString('en-US')} lb`)}${line('Sets', t.sets || null)}
        ${line('Planned workouts done', planned ? `${Math.min(100, Math.round((t.workouts / planned) * 100))}% of ${planned}` : null)}
        ${line('Cardio', t.cardio ? `${t.cardio} min` : null)}
        ${groups ? `<h3>Sets by muscle group</h3>${groups}` : ''}</div></details></div>`;
  }

  function bests(series) {
    const seen = new Set();
    const list = personalBests(series, byId).filter((r) => !seen.has(r.exId) && seen.add(r.exId)).slice(0, 3);
    return `<div class="c" id="progress-bests" style="gap:2px"><h3>Recent personal bests</h3>${list.length ? `<div>${list.map((r) => `<button class="item" data-do="history:${r.exId}">${icon('dumbbell', 24)}<span class="grow">${esc(byId[r.exId].name)}</span><b class="tn">${r.unit === 'lb' ? `${esc(r.value)} lb${r.kind === 'reps' ? ` × ${esc(r.reps)}` : ''}` : `${esc(r.value)} ${UNIT[r.unit]}`}</b>${icon('chevron-right', 20)}</button>`).join('')}</div>` : '<p class="s">Not enough data yet. A best is when you beat an earlier workout.</p>'}</div>`;
  }

  function notes(series) {
    const list = stalls(series, byId, todayIso());
    if (!list.length) return '';
    return `<div class="c" id="progress-stalls"><h3>Worth a look</h3>${list.map((x) => `<p><b>${esc(byId[x.exId].name)}</b><br><span class="s">${x.kind === 'down'
      ? `Your last 2 workouts were below your earlier best from ${nice(x.since)}.`
      : `No gain in ${x.workouts} workouts over ${x.days} days, since ${nice(x.since)}.`}</span></p>`).join('')}
      <p class="s">Based on your best set each workout (${list.every((x) => byId[x.exId].unit === 'lb') ? 'estimated one-rep max' : 'estimated one-rep max, reps or time'}). Lighter days and sore moves are left out.</p></div>`;
  }

  // ---------- next working weights ----------
  function weights() {
    const ids = [...new Set(ctx.S.sets.map((s) => s.exId))].filter((id) => byId[id]?.unit === 'lb');
    const fields = ids.map((id) => {
      const planned = ctx.currentPlan()?.days.flatMap((d) => d.exercises).find((x) => x.exId === id);
      const rules = { repMin: planned?.repMin ?? 8, repMax: planned?.repMax ?? 12, now: Date.now(), step: ctx.profile().step, max: byId[id].machine ? 500 : ctx.profile().maxWeight };
      const w = currentWeight(id, ctx.S.sessions, ctx.S.sets, ctx.kv(`weight:${id}`), rules);
      return `<label class="f"><span>${esc(byId[id].name)}</span><span><input type="text" inputmode="decimal" min="0" max="500" value="${esc(w.weight)}" data-change="weight:${id}"> lb</span></label>`;
    }).join('');
    return fold('progress-weights', 'Next working weights', fields || '<p class="s">Not enough data yet. Save some sets first.</p>');
  }

  // ---------- past workouts ----------
  function pastWorkout(s) {
    const mine = ctx.S.sets.filter((x) => x.sessionId === s.id);
    const order = [...new Set([...(s.day?.exercises || []).map((x) => x.exId), ...mine.map((x) => x.exId)])];
    const lists = order.map((exId) => {
      const sets = mine.filter((x) => x.exId === exId).sort((a, b) => a.n - b.n);
      const unit = byId[exId]?.unit;
      return sets.length ? `<p><b>${esc(byId[exId]?.name || exId)}</b></p><div class="chips">${sets.map((x) => `<button class="tn progress-set" style="flex:none" data-do="set.open:${esc(x.id)}">${unit === 'lb' ? `${esc(x.weight)} lb × ` : ''}${esc(x.reps)}${unit === 'sec' ? ' s' : ''}</button>`).join('')}</div>` : '';
    }).join('');
    return `<details data-key="h-${esc(s.id)}" class="progress-workout" style="border-top:1px solid var(--border)"><summary><span>${nice(s.date)} · ${esc(s.title)}</span></summary><div style="display:grid;gap:8px;padding-bottom:8px">${lists || '<p class="s">No sets saved.</p>'}</div></details>`;
  }

  function past() {
    const done = ctx.S.sessions.filter((s) => s.status === 'done').sort((a, b) => b.startedAt - a.startedAt);
    return fold('progress-past', 'Past workouts', done.length
      ? `<p class="s">Tap a set to change it. Your numbers update by themselves.</p><div>${done.slice(0, workouts).map(pastWorkout).join('')}</div>${done.length > workouts ? '<button data-do="progress.older">Show older workouts</button>' : ''}`
      : '<p class="s">No finished workouts yet.</p>');
  }

  // ---------- photos ----------
  const picture = (p, extra = '') => `<img src="${esc(p.image)}" alt="Progress photo from ${nice(p.date)}" style="display:block;width:100%;border-radius:10px;${extra}">`;

  function photos() {
    const list = ctx.S.photos.slice().sort(byDate);
    const big = list.find((p) => p.id === shown);
    const column = (label, p) => `<figure style="margin:0">${picture(p, 'aspect-ratio:3/4;object-fit:contain;background:var(--deep)')}<figcaption class="s">${label}: ${nice(p.date)}</figcaption></figure>`;
    return fold('progress-photos', 'Progress photos', `<p class="s">Photos stay on this phone. They are included in your backup file.</p>
      <label class="btn">${icon('camera', 20)} Add a photo<input id="progress-photo" type="file" accept="image/*" data-change="progress.photo" hidden></label>
      ${big ? `<div id="progress-big">${picture(big)}<div class="r"><span class="s">${nice(big.date)}</span><button class="link" data-do="progress.close">Close</button>${deleteButton(`progress.delPhoto:${esc(big.id)}`)}</div></div>` : ''}
      ${list.length > 1 ? `<h3>First and latest</h3><div id="progress-compare" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${column('First', list[0])}${column('Latest', list.at(-1))}</div><h3>All photos</h3>` : ''}
      ${list.length ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${list.slice().reverse().map((p) => `<button class="progress-thumb" data-do="progress.open:${esc(p.id)}" aria-label="Enlarge photo from ${nice(p.date)}" style="display:block;background:none;padding:0">${picture(p, 'aspect-ratio:3/4;object-fit:cover')}<span class="s">${nice(p.date)}</span></button>`).join('')}</div>` : '<p class="s">No photos yet.</p>'}`);
  }

  ctx.addView('progress', () => {
    const series = allSeries(ctx.S.sessions, ctx.S.sets, byId);
    const main = performance(series);
    // The estimate follows the lift shown above, including the default one.
    const shownLift = main.match(/<option value="([^"]+)" selected>/)?.[1];
    return `${appHeader()}<div class="in"><h1>Progress</h1>${ranges()}${main}${summary()}${bests(series)}
      <button class="go split" data-do="report.open:month"><span style="display:flex;align-items:center;gap:14px">${icon('file-text', 24)}Monthly report</span>${icon('arrow-right', 24)}</button>
      ${numbers()}${estimate(series, shownLift)}${notes(series)}${ctx.slot('progress')}${weights()}${past()}${photos()}</div>`;
  });

  // ---------- actions ----------
  const see = (id) => document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
  const choose = (next) => { range = next; ctx.closeSheet(); ctx.render(); };

  ctx.addActions({
    'progress.range': (v) => { if (RANGES[v]) choose(v); },
    'progress.more': () => openSheet(moreSheet),
    'progress.custom'() {
      const from = document.getElementById('progress-from').value;
      const to = document.getElementById('progress-to').value;
      if (!from || !to || from > to) { document.getElementById('progress-range-error').textContent = 'Pick a start date and a later end date.'; return; }
      custom = { from, to };
      choose('custom');
    },
    'progress.older': () => { workouts += 20; ctx.render(); },
    'progress.open': (id) => { shown = id; ctx.render(); see('progress-big'); },
    'progress.close': () => { shown = null; ctx.render(); },
    async 'progress.delPhoto'(id) {
      const spec = `progress.delPhoto:${id}`;
      if (armed !== spec) { armed = spec; ctx.render(); return see('progress-big'); }
      armed = null;
      await ctx.del('photos', id);
      shown = null;
      ctx.render();
    },
  });

  ctx.addChanges({
    'progress.lift': (_, input) => { picked = input.value; ctx.render(); },
    async 'progress.photo'(_, input) {
      const file = input.files[0];
      if (!file) return;
      let image;
      try { image = await shrinkImage(file, 1000); } catch {
        ctx.notify('That file could not be opened as a photo.');
        return ctx.render(true);
      }
      const at = Date.now();
      await ctx.put('photos', { id: `photo-${at}`, date: todayIso(), at, image });
      ctx.notify(''); // drop an old "could not open" message
      ctx.render();
    },
  });
}
