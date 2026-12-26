// Goals, the countdown, the weekly check-in and the monthly recap.
import { goalProgress, weekSummary, monthRecap, monthsWithData } from '../reports.js';
import { addDays, todayIso, weekIndexFor } from '../generator.js';

const FIELD = 'style="width:100%;background:var(--deep);color:var(--ink);border:1px solid var(--line);border-radius:10px;font:inherit;min-height:44px;padding:4px 10px"';
const num = (v, places = 0) => (v === null ? null : Number(v.toFixed(places)));
const signed = (v, places = 0) => `${v > 0 ? '+' : ''}${num(v, places)}`;
const dayText = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

export default function setup(ctx) {
  const { esc } = ctx;
  let month = null;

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
    return `<p>${text}</p>${w.tooFast ? `<p class="why">Getting to ${esc(w.target)} lb by ${date(targetDate)} means losing more than 1% of your weight each week. That is hard to keep up. About ${w.tooFast.suggest} lb by then is more realistic.</p>` : ''}
      ${w.fastTrend ? '<p class="why">You are losing more than 1% a week. Please slow down and eat enough.</p>' : ''}`;
  }

  function goalBlocks(p, g) {
    return `${p.weight ? measureBlock('Weight', 'lb', p.weight) + weightLines(p.weight, g.targetDate) : ''}${p.waist ? measureBlock('Waist', 'in', p.waist) : ''}`;
  }

  const countdown = (g, days) => (days > 0 ? `<p><span class="num" style="font-size:40px">${days}</span> ${days === 1 ? 'day' : 'days'} to go</p>`
    : days === 0 ? '<h2>Today is the day</h2>' : `<p class="s">Your goal date passed ${dayText(-days)} ago. Set a new one on Progress.</p>`)
    + `<p class="s">${date(g.targetDate)}</p>`;

  function form(g) {
    const v = (key) => esc(g?.[key] ?? '');
    return `<form id="goals-form" onsubmit="return false" style="display:grid;gap:10px">
      <label>What is the goal for?<input type="text" name="reason" maxlength="60" value="${v('reason')}" ${FIELD}></label>
      <label class="f"><span>Goal date</span><input type="date" name="targetDate" min="${addDays(todayIso(), 1)}" value="${v('targetDate')}"></label>
      <label class="f"><span>Target weight (lb)</span><input type="number" name="targetWeight" inputmode="decimal" step="any" value="${v('targetWeight')}"></label>
      <label class="f"><span>Target waist (in)</span><input type="number" name="targetWaist" inputmode="decimal" step="any" value="${v('targetWaist')}"></label>
      <p class="s">Fill in what you want. You can leave the rest empty.</p>
      <p class="why" id="goals-error" role="alert"></p>
      <button class="go" data-do="goals.save">Save goal</button></form>`;
  }

  ctx.addCard('progress', 5, () => {
    const g = goals();
    if (!g) return `<div class="c"><h2>Set a goal</h2>${form(g)}</div>`;
    const p = goalProgress(g, ctx.S.body, todayIso());
    return `<div class="c" id="goals-card"><h2 style="overflow-wrap:anywhere">${esc(g.reason || 'Your goal')}</h2>
      ${g.targetDate ? countdown(g, p.daysLeft) : ''}${goalBlocks(p, g)}
      <details data-key="goals-edit"><summary>Change goal</summary>${form(g)}<button class="link" data-do="goals.remove">Remove goal</button></details></div>`;
  });

  ctx.addCard('today', 5, () => {
    const g = goals();
    if (!g?.targetDate) return '';
    const { daysLeft, weight: w } = goalProgress(g, ctx.S.body, todayIso());
    return `<div class="c" id="goals-countdown"><h3 style="overflow-wrap:anywhere">${esc(g.reason || 'Your goal')}</h3>${countdown(g, daysLeft)}
      ${w && w.now !== null ? `${bar(w.percent)}<p class="s">Weight ${esc(w.now)} lb, target ${esc(w.target)} lb</p>` : ''}</div>`;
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
      ${line('Average weight', s.weight === null ? null : `${num(s.weight, 1)} lb`)}
      ${line('Weight change', s.weightChange === null ? null : `${signed(s.weightChange, 1)} lb`)}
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

  // ---------- monthly recap ----------
  const monthName = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  function chart(title, list, key) {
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

  // One row: this month, with the change from the month before.
  function against(label, r, key, unit = '', places = 0) {
    const now = r[key];
    const old = r.before?.[key] ?? null;
    const empty = now === null || (now === 0 && !old);
    const delta = !empty && old !== null ? `<span class="s"> (${signed(now - old, places)})</span>` : '';
    return line(label, empty ? null : `${num(now, places)}${unit}${delta}`);
  }

  const photo = (p, label) => (p.image?.startsWith('data:image/') ? `<figure style="margin:0"><img src="${esc(p.image)}" alt="${label} photo" style="width:100%;border-radius:10px;display:block"><figcaption class="s">${date(p.date)}</figcaption></figure>` : '');

  function recap(r) {
    if (r.workouts < 2) return '<p class="s">Not enough data yet. Finish 2 workouts in a month to see its recap.</p>';
    const lifts = r.lifts.map((c) => line(esc(c.name), c.weight || c.reps
      ? `${gain(c)}<span class="s">${c.since === 'first' ? ' this month' : ''}</span>`
      : '<span class="s">Same</span>')).join('');
    return `${r.before ? '<p class="s">Numbers in ( ) are the change from the month before.</p>' : ''}
      ${against('Workouts', r, 'workouts')}${against('Sets', r, 'sets')}${against('Cardio', r, 'cardio', ' min')}
      ${against('Average weight', r, 'weight', ' lb', 1)}${against('Average calories', r, 'kcal')}${against('Average protein', r, 'protein', ' g')}
      ${against('Sleep (1 to 5)', r, 'sleep', '', 1)}${against('Feel (1 to 5)', r, 'feel', '', 1)}
      ${line('Planned workouts done', r.consistency === null ? null : `${r.consistency}%`)}
      ${line('Good weeks in a row', r.streak)}
      <p class="s">A good week has at least 3 of every 4 workouts done.</p>
      ${line('XP earned', r.xp)}
      ${chart('Workouts each week', r.bars, 'workouts')}${chart('Cardio minutes each week', r.bars, 'cardio')}
      <h3>Strength</h3>${lifts || '<p class="s">Not enough data yet</p>'}
      ${r.photos ? `<h3>Photos</h3><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${photo(r.photos[0], 'Earlier')}${photo(r.photos[1], 'Later')}</div>` : ''}
      ${r.goal && (r.goal.weight || r.goal.waist) ? `<h3>Goal progress</h3>${[['Weight', 'lb', r.goal.weight], ['Waist', 'in', r.goal.waist]].map(([n, u, m]) => (m ? measureBlock(n, u, m) : '')).join('')}` : ''}`;
  }

  ctx.addCard('progress', 30, () => {
    const today = todayIso();
    const months = monthsWithData(ctx.S, today);
    if (!months.length) return '<div class="c" id="goals-month"><h2>Monthly recap</h2><p class="s">Not enough data yet</p></div>';
    const shown = months.includes(month) ? month : months[0];
    const r = monthRecap(ctx.S, shown, today);
    return `<div class="c" id="goals-month"><h2>Monthly recap</h2>
      <label class="f"><span>Month</span><select data-change="goals.month">${months.map((m) => `<option value="${esc(m)}" ${m === shown ? 'selected' : ''}>${esc(monthName(m))}${m === today.slice(0, 7) ? ' (so far)' : ''}</option>`).join('')}</select></label>
      ${recap(r)}</div>`;
  });

  // ---------- actions ----------
  const close = (key) => document.querySelector(`details[data-key="${key}"]`)?.removeAttribute('open');
  let armed = false;

  ctx.addActions({
    async 'goals.save'() {
      const f = new FormData(document.getElementById('goals-form'));
      const error = (text) => { document.getElementById('goals-error').textContent = text; };
      const number = (name) => (f.get(name) === '' ? null : Number(f.get(name)));
      const next = { targetDate: f.get('targetDate') || null, targetWeight: number('targetWeight'), targetWaist: number('targetWaist'), reason: f.get('reason').trim() };
      const old = goals();
      if (!next.targetDate && !next.targetWeight && !next.targetWaist) return error('Add a date, a weight or a waist size first.');
      if (next.targetDate && next.targetDate <= todayIso() && next.targetDate !== old?.targetDate) return error('Pick a date after today.');
      if (next.targetWeight !== null && !(next.targetWeight >= 50 && next.targetWeight <= 700)) return error('Enter a weight from 50 to 700 lb.');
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
    'goals.month'(_, input) {
      month = input.value;
      ctx.render();
    },
  });
}
