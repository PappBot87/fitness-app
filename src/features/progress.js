// Progress tracking: body weight and waist, strength over time, and progress photos.
import { todayIso, daysBetween } from '../generator.js';
import { weightTrend } from '../trends.js';
import { byId } from '../exercises.js';
import { appHeader } from '../ui/parts.js';
import { LIMITS, round1, readMeasure, mergeBody, smoothed, strengthHistory } from '../progress-math.js';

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

const $ = (id) => document.getElementById(id);
const byDate = (a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0);

export default function setup(ctx) {
  const { esc } = ctx;
  const nice = (date) => esc(ctx.prettyDate(date));
  const bodyRow = (date) => ctx.S.body.find((r) => r.date === date);
  let editing = false; // Today card
  let picked = null; // day shown in the Progress form; null = today
  let shown = null; // enlarged photo id
  let armed = null; // data-do of a delete button waiting for its second tap

  // Tapping anything else cancels a waiting delete.
  document.addEventListener('click', (e) => {
    const spec = e.target.closest('[data-do]')?.dataset.do;
    if (!armed || spec === armed) return;
    const button = document.querySelector(`[data-do="${armed}"]`);
    if (button) button.textContent = 'Delete';
    armed = null;
  }, true);
  const deleteButton = (spec) => `<button class="link" data-do="${spec}">${armed === spec ? 'Tap again to delete' : 'Delete'}</button>`;

  const field = (id, label, kind, value) => `<label class="f"><span>${label}</span><input id="${id}" type="number" inputmode="decimal" step="0.1" min="${LIMITS[kind][0]}" max="${LIMITS[kind][1]}" value="${esc(value)}"></label>`;
  const errorLine = (id) => `<p class="why" id="${id}" role="alert" hidden></p>`;
  const say = (id, text, className = 'why') => Object.assign($(id), { textContent: text, className, hidden: false });

  // Returns the number, null for an empty box, or undefined after showing what is wrong.
  function read(inputId, kind, errorId) {
    const input = $(inputId);
    const value = input.validity.badInput ? undefined : readMeasure(input.value, kind);
    const [min, max] = LIMITS[kind];
    if (value === undefined) say(errorId, `Enter a ${kind} from ${min} to ${max} ${kind === 'weight' ? 'lb' : 'inches'}.`);
    return value;
  }

  // ---------- Today ----------
  ctx.addCard('today', 20, () => {
    const weight = bodyRow(todayIso())?.weight;
    if (weight && !editing) {
      return `<div class="c" id="progress-today"><div class="r"><h3>Body weight</h3><button class="link" data-do="progress.edit">Edit</button></div><p>Today: <b>${esc(weight)} lb</b></p></div>`;
    }
    return `<div class="c" id="progress-today"><h3>Body weight</h3>${field('progress-today-weight', 'Weight today (lb)', 'weight', weight ?? '')}
      ${errorLine('progress-today-error')}<button data-do="progress.saveToday">Save weight</button>
      ${weight ? '<button class="link" data-do="progress.cancel">Cancel</button>' : ''}</div>`;
  });

  // ---------- Progress: body ----------
  function chart(points) {
    if (points.length < 2) return '<p class="s">Not enough data yet. The chart needs 2 weigh-ins.</p>';
    const values = points.flatMap((p) => [p.weight, p.average]);
    const low = Math.floor(Math.min(...values) - 1);
    const high = Math.ceil(Math.max(...values) + 1);
    const span = daysBetween(points[0].date, points.at(-1).date) || 1;
    const x = (p) => round1(34 + (daysBetween(points[0].date, p.date) / span) * 278);
    const y = (v) => round1(10 + ((high - v) / (high - low)) * 120);
    const grid = [high, (high + low) / 2, low].map((v) => `<line x1="34" x2="312" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="0" y="${y(v) + 4}">${Math.round(v)}</text>`).join('');
    const label = (date) => esc(new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
    return `<svg id="progress-chart" viewBox="0 0 320 154" role="img" aria-label="Body weight chart" style="width:100%;font-size:11px;fill:var(--faint)">${grid}
      <polyline fill="none" stroke="var(--coral)" stroke-width="2.5" stroke-linejoin="round" points="${points.map((p) => `${x(p)},${y(p.average)}`).join(' ')}"/>
      ${points.map((p) => `<circle cx="${x(p)}" cy="${y(p.weight)}" r="3" fill="var(--ink)"/>`).join('')}
      <text x="34" y="149">${label(points[0].date)}</text><text x="312" y="149" text-anchor="end">${label(points.at(-1).date)}</text></svg>
      <p class="s">Dots are weigh-ins. The line is your 7-day average. Last 90 days.</p>`;
  }

  const stat = (label, value) => `<div class="r"><span class="s">${label}</span><b>${value}</b></div>`;

  function entry(r) {
    const parts = [r.weight ? `${esc(r.weight)} lb` : '', r.waist ? `waist ${esc(r.waist)} in` : ''].filter(Boolean).join(', ');
    return `<div class="progress-entry r" style="border-top:1px solid var(--line);padding-top:6px;flex-wrap:wrap;gap:0 8px"><span>${nice(r.date)}<br><b>${parts}</b></span>
      <span class="r" style="margin-left:auto"><button class="link" data-do="progress.pick:${esc(r.date)}">Edit</button>${deleteButton(`progress.delBody:${esc(r.date)}`)}</span></div>`;
  }

  ctx.addCard('progress', 10, () => {
    const today = todayIso();
    const rows = ctx.S.body.slice().sort(byDate);
    const weighed = rows.filter((r) => r.weight > 0);
    const trend = weightTrend(ctx.S.body, today);
    const recentWeek = weighed.some((r) => r.date <= today && daysBetween(r.date, today) < 7);
    const none = 'Not enough data yet';
    const rate = trend.perWeek === null ? none : `${trend.perWeek > 0.05 ? '+' : ''}${round1(trend.perWeek) || 0} lb`;
    const date = picked || today;
    const row = bodyRow(date);
    const waist = rows.filter((r) => r.waist > 0).at(-1);
    const from = weighed.length ? weighed.at(-1).date : today;
    const points = smoothed(ctx.S.body).filter((p) => daysBetween(p.date, from) < 90);
    const list = rows.slice().reverse();
    return `<h2>Body weight</h2><div class="c">
      ${stat('Latest', weighed.length ? `${esc(weighed.at(-1).weight)} lb` : none)}
      ${stat('7-day average', recentWeek ? `${round1(trend.average)} lb` : none)}
      ${stat('Change per week', rate)}
      ${waist ? stat('Latest waist', `${esc(waist.waist)} in`) : ''}
      ${trend.perWeek === null ? '<p class="s">Change per week needs 4 weigh-ins over 10 days or more.</p>' : ''}
      ${chart(points)}
      <p class="s">Changes of about 2 lb a day are normal water shifts.</p></div>
    <div class="c" id="progress-form"><h3>${picked ? 'Edit a day' : 'Add or edit a day'}</h3>
      <label class="f"><span>Date</span><input id="progress-date" type="date" max="${today}" value="${esc(date)}" data-change="progress.date"></label>
      ${field('progress-weight', 'Weight (lb)', 'weight', row?.weight ?? '')}
      ${field('progress-waist', 'Waist (inches)', 'waist', row?.waist ?? '')}
      <p class="s">An empty box keeps what is already saved.</p>${errorLine('progress-msg')}
      <button data-do="progress.saveDay">Save entry</button></div>
    ${list.length ? `<div class="c"><h3>Recent entries</h3>${list.slice(0, 7).map(entry).join('')}
      ${list.length > 7 ? `<details data-key="progress-older"><summary>Older entries</summary><div style="display:grid;gap:10px">${list.slice(7).map(entry).join('')}</div></details>` : ''}</div>` : ''}`;
  });

  // ---------- Progress: strength ----------
  function spark(points) {
    const values = points.map((p) => p.value);
    const low = Math.min(...values);
    const range = Math.max(...values) - low;
    const xy = points.map((p, i) => `${round1(4 + (i / (points.length - 1)) * 292)},${round1(range ? 36 - ((p.value - low) / range) * 32 : 20)}`);
    return `<svg viewBox="0 0 300 40" role="img" aria-label="Trend over ${points.length} workouts" style="width:100%"><polyline fill="none" stroke="var(--coral)" stroke-width="2.5" stroke-linejoin="round" points="${xy.join(' ')}"/>${xy.map((p) => `<circle cx="${p.split(',')[0]}" cy="${p.split(',')[1]}" r="3" fill="var(--ink)"/>`).join('')}</svg>`;
  }

  function lift(h) {
    const unit = { lb: 'lb', bw: 'reps', sec: 'seconds' }[h.unit];
    const show = (v) => (h.unit === 'lb' ? Math.round(v) : v);
    const what = { lb: 'Estimated strength', bw: 'Most reps in a set', sec: 'Longest hold' }[h.unit];
    let body = '<p class="s">Not enough data yet. Do this one in 2 workouts.</p>';
    if (h.workouts >= 2) {
      const [first, last] = [h.points[0], h.points.at(-1)];
      const trend = h.points.length < 2 ? '<p class="s">Not enough data yet. Estimates need sets of 12 reps or fewer.</p>'
        : `<p>${what}: <b>${show(first.value)}</b> first, <b>${show(last.value)} ${unit}</b> latest</p>${spark(h.points)}`;
      const bests = [
        h.heaviest ? `heaviest set ${esc(h.heaviest.weight)} lb × ${esc(h.heaviest.reps)}` : '',
        h.best ? `${h.unit === 'lb' ? 'top estimate ' : ''}${show(h.best.value)} ${unit} on ${nice(h.best.date)}` : '',
      ].filter(Boolean).join(', ');
      body = `${trend}<p class="s">Personal best: ${bests}</p>`;
    }
    return `<div class="progress-lift" style="border-top:1px solid var(--line);padding-top:10px;display:grid;gap:4px"><h3>${esc(byId[h.exId].name)}</h3>${body}</div>`;
  }

  ctx.addCard('progress', 20, () => {
    const history = strengthHistory(ctx.S.sessions, ctx.S.sets, byId);
    return `<h2>Strength</h2><div class="c">${history.length
      ? `<p class="s">Estimated strength is about the most you could lift once. It comes from sets of 12 reps or fewer. You do not need to test it.</p>${history.map(lift).join('')}`
      : '<p class="s">Not enough data yet. Finish a workout first.</p>'}</div>`;
  });

  // ---------- Progress: photos ----------
  const picture = (p, extra = '') => `<img src="${esc(p.image)}" alt="Progress photo from ${nice(p.date)}" style="display:block;width:100%;border-radius:10px;${extra}">`;

  ctx.addCard('progress', 40, () => {
    const photos = ctx.S.photos.slice().sort(byDate);
    const big = photos.find((p) => p.id === shown);
    const column = (label, p) => `<figure style="margin:0">${picture(p, 'aspect-ratio:3/4;object-fit:contain;background:var(--deep)')}<figcaption class="s">${label}: ${nice(p.date)}</figcaption></figure>`;
    return `<h2>Progress photos</h2><div class="c">
      <p class="s">Photos stay on this phone. They are included in your backup file.</p>
      <label class="btn">Add a photo<input id="progress-photo" type="file" accept="image/*" data-change="progress.photo" hidden></label>
      ${big ? `<div id="progress-big">${picture(big)}<div class="r"><span class="s">${nice(big.date)}</span><button class="link" data-do="progress.close">Close</button>${deleteButton(`progress.delPhoto:${esc(big.id)}`)}</div></div>` : ''}
      ${photos.length > 1 ? `<h3>First and latest</h3><div id="progress-compare" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${column('First', photos[0])}${column('Latest', photos.at(-1))}</div><h3>All photos</h3>` : ''}
      ${photos.length ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${photos.slice().reverse().map((p) => `<button class="progress-thumb" data-do="progress.open:${esc(p.id)}" aria-label="Enlarge photo from ${nice(p.date)}" style="display:block;background:none;padding:0">${picture(p, 'aspect-ratio:3/4;object-fit:cover')}<span class="s">${nice(p.date)}</span></button>`).join('')}</div>` : '<p class="s">No photos yet.</p>'}</div>`;
  });

  // ---------- actions ----------
  const confirmed = (spec) => {
    if (armed === spec) { armed = null; return true; }
    armed = spec;
    ctx.render();
    return false;
  };
  const see = (id) => $(id)?.scrollIntoView({ block: 'nearest' });

  ctx.addView('progress', () => `${appHeader()}<div class="in"><h1>Progress</h1>${ctx.slot('progress')}</div>`);
  ctx.addActions({
    'progress.edit': () => { editing = true; ctx.render(); },
    'progress.cancel': () => { editing = false; ctx.render(); },
    async 'progress.saveToday'() {
      const weight = read('progress-today-weight', 'weight', 'progress-today-error');
      if (weight === null) say('progress-today-error', 'Enter your weight first.');
      if (!weight) return;
      const date = todayIso();
      await ctx.put('body', mergeBody(bodyRow(date), date, { weight }));
      editing = false;
      ctx.render();
    },
    async 'progress.saveDay'() {
      const date = $('progress-date').value;
      if (!date || date > todayIso()) return say('progress-msg', 'Pick today or an earlier date.');
      const weight = read('progress-weight', 'weight', 'progress-msg');
      if (weight === undefined) return;
      const waist = read('progress-waist', 'waist', 'progress-msg');
      if (waist === undefined) return;
      if (weight === null && waist === null) return say('progress-msg', 'Enter a weight or a waist size.');
      await ctx.put('body', mergeBody(bodyRow(date), date, { weight, waist }));
      picked = null;
      ctx.render();
      say('progress-msg', `Saved for ${ctx.prettyDate(date)}.`, 'ok');
    },
    'progress.pick': (date) => { picked = date; ctx.render(); $('progress-form').scrollIntoView(); },
    async 'progress.delBody'(date) {
      if (!confirmed(`progress.delBody:${date}`)) return;
      await ctx.del('body', date);
      if (picked === date) picked = null;
      ctx.render();
    },
    'progress.open': (id) => { shown = id; ctx.render(); see('progress-big'); },
    'progress.close': () => { shown = null; ctx.render(); },
    async 'progress.delPhoto'(id) {
      if (!confirmed(`progress.delPhoto:${id}`)) return see('progress-big');
      await ctx.del('photos', id);
      shown = null;
      ctx.render();
    },
  });

  ctx.addChanges({
    // Show what is saved for the chosen day, without wiping anything already typed.
    'progress.date': (_, input) => {
      const row = bodyRow(input.value);
      for (const kind of ['weight', 'waist']) {
        const box = $(`progress-${kind}`);
        if (box.value === box.defaultValue) box.value = box.defaultValue = row?.[kind] ?? '';
      }
      $('progress-msg').hidden = true;
    },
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
