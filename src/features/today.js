// The Today screen, notices and the daily insight.
import { byId } from '../exercises.js';
import { todayIso, addDays } from '../generator.js';
import { dailyTarget } from '../nutrition.js';
import { estimateMinutes, elapsedMs, durationText } from '../workout-math.js';
import { dailyInsight } from '../insight.js';
import { heroPhoto } from '../photos.js';
import { appHeader, metricRow, icon, esc } from '../ui/parts.js';
import { openSheet } from '../ui/sheet.js';
import { HEALTH } from './workout.js';
import { shownWeight } from '../units.js';

export const greeting = (hour, name) => `${hour >= 4 && hour < 12 ? 'Morning' : hour >= 12 && hour < 17 ? 'Afternoon' : 'Evening'}${name ? `, ${name}` : ''}`;
const hm = (h) => `${Math.floor(h)}h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}m`;

export default function setup(ctx) {
  const food = () => ctx.S.food.filter((f) => f.date === todayIso()).reduce((n, f) => n + f.kcal, 0);
  const health = () => ctx.S.health.find((h) => h.date === todayIso());

  function hero() {
    const a = ctx.active();
    const plan = ctx.currentPlan();
    const frame = (photo, title, sub, button) => `<section class="hero"><img src="${photo}" alt=""><div class="body"><h2>${esc(title)}</h2><p class="s">${sub}</p>${button}</div></section>`;
    const go = (action, label) => `<button class="go split" data-do="${action}"><span>${label}</span>${icon('arrow-right', 24)}</button>`;
    if (a) return frame(heroPhoto({ place: a.place }), a.title, `In progress, ${durationText(elapsedMs(a, Date.now()))}`, go('go:workout', 'Resume workout'));
    const i = ctx.nextDayIndex(plan);
    if (i === null) return frame(heroPhoto({ rest: true }), 'Week complete', 'Your next week appears on its first day.', go('go:train', 'See your week'));
    const lighter = ctx.lighterToday();
    const day = ctx.dayShown(plan, i, lighter);
    const when = plan.days[i].date === todayIso() ? '' : plan.days[i].date < todayIso() ? 'Catch up • ' : `${esc(ctx.prettyDate(plan.days[i].date))} • `;
    const place = (ctx.profile().place || 'home') === 'gym' ? 'Gym' : 'Home';
    return frame(heroPhoto({ place: ctx.profile().place, lighter }), day.title, `${when}${estimateMinutes(day)} min • ${place}${lighter ? ' • Lighter' : ''}`, go(`start:${i}`, 'Start workout'));
  }

  function summary() {
    const h = health();
    const p = ctx.profile();
    const t = dailyTarget(ctx.kv('nutrition'), ctx.S.body, todayIso());
    const kcal = food();
    const goals = ctx.S.goalItems.filter((g) => !g.archived);
    const goal = (kind, fallback) => goals.find((g) => g.kind === kind)?.target || fallback;
    const weight = [...ctx.S.body].filter((r) => r.weight > 0).sort((x, y) => x.date.localeCompare(y.date)).at(-1);
    const rows = [
      metricRow({ iconName: 'footprints', value: h?.steps != null ? h.steps.toLocaleString('en-US') : '–', unit: 'steps', share: h?.steps != null ? h.steps / goal('steps', 8000) : null, none: 'No watch yet', action: 'go:health' }),
      metricRow({ iconName: 'moon', value: h?.sleepHours ? hm(h.sleepHours) : '–', unit: 'sleep', share: h?.sleepHours ? h.sleepHours / goal('sleep', 8) : null, none: 'No watch yet', action: 'go:health' }),
      metricRow({ iconName: 'flame', value: kcal.toLocaleString('en-US'), unit: 'kcal', share: t.kcal ? kcal / t.kcal : null, none: 'Set a target', action: 'go:food' }),
      metricRow({ iconName: 'scale', value: weight ? shownWeight(weight.weight, p.bodyUnit) : '–', unit: weight ? p.bodyUnit : 'weight', none: weight ? esc(ctx.prettyDate(weight.date)) : 'Log it', action: weight ? 'weight.page' : 'weight.open' }),
    ];
    return `<h2>Today</h2><div class="c metrics">${rows.join('')}</div>`;
  }

  const quick = () => `<div class="quick"><button data-do="weight.open">${icon('scale', 24)}Log weight</button><button data-do="food.snap">${icon('camera', 24)}Snap a meal</button><button data-do="food.water:250">${icon('droplet', 24)}Add water</button><button data-do="health.sync">${icon('refresh-cw', 24)}Garmin</button></div>`;

  function insight() {
    const x = dailyInsight({ S: ctx.S, today: todayIso(), target: dailyTarget(ctx.kv('nutrition'), ctx.S.body, todayIso()), exercises: byId });
    return x ? `<button class="c" style="text-align:left;justify-content:stretch;gap:4px;font-weight:400;display:grid" data-do="${x.action}"><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p><p class="s">Why: ${esc(x.why)}</p></button>` : '';
  }

  // Things worth a look. Each one is worked out from saved data, so nothing nags after it is done.
  const notices = () => {
    const today = todayIso();
    const p = ctx.profile();
    const list = [];
    if (ctx.updateReady()) list.push(['An update is ready', 'Your data stays as it is.', 'update']);
    if (p.weighReminder && new Date().toTimeString().slice(0, 5) >= p.weighReminder && !ctx.S.body.some((r) => r.date === today && r.weight > 0)) list.push(['Daily weigh-in', 'You asked to be reminded.', 'weight.open']);
    const lastBackup = ctx.kv('lastBackup');
    if (ctx.S.sessions.filter((s) => s.status === 'done').length >= 2 && (!lastBackup || lastBackup < addDays(today, -14))) list.push(['Save a backup', lastBackup ? `Your last one was ${ctx.prettyDate(lastBackup)}.` : 'You have not saved one yet.', 'go:settings']);
    if (!p.name) list.push(['Add your name', 'The app greets you with it. It stays on this phone.', 'go:settings']);
    return [...list, ...ctx.noticeSources.flatMap((f) => f())];
  };

  ctx.addView('today', () => {
    const plan = ctx.currentPlan();
    const i = ctx.active() ? null : ctx.nextDayIndex(plan);
    return `${appHeader({ bell: true, dot: notices().length > 0 })}<div class="in"><h1 style="margin:4px 0 4px">${esc(greeting(new Date().getHours(), ctx.profile().name))}</h1>${ctx.updateCard()}${hero()}${summary()}${quick()}${insight()}
      ${i === null ? '' : ctx.dayList(plan, i)}${ctx.slot('today')}${ctx.levelCard()}${HEALTH}</div>`;
  });
  ctx.addActions({
    'notices.open': () => openSheet(() => { const n = notices(); return `<h2>Notifications</h2>${n.length ? `<div>${n.map(([t, s, act]) => `<button class="item" data-do="notice:${act}"><span class="grow"><b>${esc(t)}</b><br><span class="s">${esc(s)}</span></span>${icon('chevron-right', 20)}</button>`).join('')}</div>` : '<p class="s">Nothing needs your attention.</p>'}<button data-do="sheet.close">Close</button>`; }),
    async notice(...args) { ctx.closeSheet(); await ctx.actions[args[0]](...args.slice(1)); },
  });
}
