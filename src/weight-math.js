// Pure maths for body weight and measurements. Weights here are always lb.
import { addDays, daysBetween } from './generator.js';
import { weighinFromBody } from './db.js';
import { LIMITS, round1, readMeasure } from './progress-math.js';
import { weightTrend } from './trends.js';
import { toLb, fromLb, shownWeight } from './units.js';
import { setVolume } from './workout-math.js';

export const BIG_JUMP = 0.05; // further than this from the 7-day average asks twice
export const SWING = 0.01; // a day-to-day change up to this share of body weight is ordinary
export const MEASURES = [['waist', 'Waist', 'in'], ['chest', 'Chest', 'in'], ['arm', 'Arm', 'in'], ['thigh', 'Thigh', 'in'], ['bodyFat', 'Body fat', '%']];
export const FAT_SOURCES = ['scale', 'caliper', 'tape', 'scan', 'other'];

const cents = (n) => Math.round(n * 100) / 100;
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const byTime = (a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0);
const isSynced = (w) => Boolean(w.source && w.source !== 'manual' && w.sourceId != null);

// Typed text to lb: null for empty, undefined when it is not a weight from 50 to 700 lb.
export function readWeight(text, unit) {
  const t = String(text).trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return undefined;
  const lb = unit === 'kg' ? toLb(n, 'kg') : round1(n);
  return lb >= LIMITS.weight[0] && lb <= LIMITS.weight[1] ? lb : undefined;
}
export const rangeMessage = (unit) => (unit === 'kg'
  ? `Enter a weight from ${Math.ceil(fromLb(LIMITS.weight[0], 'kg'))} to ${Math.floor(fromLb(LIMITS.weight[1], 'kg'))} kg.`
  : `Enter a weight from ${LIMITS.weight[0]} to ${LIMITS.weight[1]} lb.`);

// Every weigh-in, oldest first. A day that only has a body row still counts as one weigh-in.
export function allWeighins(weighins, body) {
  const days = new Set(weighins.map((w) => w.date));
  return [...weighins, ...body.filter((r) => !days.has(r.date)).map(weighinFromBody).filter(Boolean)].sort(byTime);
}

// One row per day with weigh-ins: the mean of that day.
export function dayValues(list) {
  const days = new Map();
  for (const w of list) days.set(w.date, [...(days.get(w.date) || []), w.lb]);
  return [...days].map(([date, v]) => ({ date, weight: cents(mean(v)), count: v.length })).sort((a, b) => a.date.localeCompare(b.date));
}

// Mean of the days with weigh-ins in the 7 days ending on `date`, or null.
export function averageAt(days, date) {
  const from = addDays(date, -7);
  return mean(days.filter((d) => d.date > from && d.date <= date).map((d) => d.weight));
}

const hasOther = (row) => Object.entries(row).some(([k, v]) => !['id', 'date', 'weight'].includes(k) && v != null && v !== '');

// Works out every write for a change to weigh-ins. save = entries to add or update, remove = ids.
// A synced entry with a source and sourceId that is already stored updates that row, never adds one.
// Returns [{store, row}] for puts and [{store, del: id}] for deletes.
export function planWeighins({ weighins, body }, { save = [], remove = [] }) {
  const list = new Map(allWeighins(weighins, body).map((w) => [w.id, w]));
  const stored = new Set(weighins.map((w) => w.id));
  const puts = new Map();
  const dels = new Set();
  const touched = new Set();
  for (const id of remove) {
    const old = list.get(id);
    if (!old) continue;
    touched.add(old.date);
    list.delete(id);
    if (stored.has(id)) dels.add(id);
  }
  for (const entry of save) {
    const twin = isSynced(entry) ? [...list.values()].find((w) => w.source === entry.source && w.sourceId === entry.sourceId) : null;
    const next = { ...entry, note: entry.note || (twin ? twin.note : '') || '', id: twin?.id ?? (isSynced(entry) ? `${entry.source}-${entry.sourceId}` : entry.id) };
    const old = list.get(next.id);
    if (old && stored.has(next.id) && ['date', 'at', 'lb', 'note', 'source', 'sourceId'].every((k) => old[k] === next[k])) continue;
    if (old) touched.add(old.date);
    touched.add(next.date);
    list.set(next.id, next);
    puts.set(next.id, next);
    dels.delete(next.id);
  }
  // Days that only had a body row get a real weigh-in once they are touched.
  for (const w of list.values()) if (touched.has(w.date) && !stored.has(w.id) && !puts.has(w.id)) puts.set(w.id, w);

  const ops = [...[...dels].map((id) => ({ store: 'weighins', del: id })), ...[...puts.values()].map((row) => ({ store: 'weighins', row }))];
  const rest = [...list.values()];
  for (const date of [...touched].sort()) {
    const old = body.find((r) => r.date === date);
    const same = rest.filter((w) => w.date === date);
    if (same.length) ops.push({ store: 'body', row: { waist: null, ...old, id: date, date, weight: cents(mean(same.map((w) => w.lb))) } });
    else if (old && hasOther(old)) ops.push({ store: 'body', row: { ...old, weight: null } });
    else if (old) ops.push({ store: 'body', del: old.id });
  }
  return ops;
}

// ---------- goal, ranges and stats ----------
// The active weight goal from the newer goal list, else the older single goal. null if none.
export function weightGoal(goalItems, goals, days) {
  const item = (goalItems || []).find((g) => g.kind === 'weight' && !g.archived && g.target > 0);
  const target = item?.target ?? goals?.targetWeight;
  if (!(target > 0)) return null;
  const setAt = item ? item.setAt : goals.setAt;
  // Without a saved start, use the day closest to when the goal was set.
  const gap = (d) => Math.abs(daysBetween(String(setAt || days[0].date).slice(0, 10), d.date));
  const near = typeof setAt === 'string' && days.length ? days.reduce((a, b) => (gap(b) <= gap(a) ? b : a)) : days[0];
  return { target, start: item?.start > 0 ? item.start : near?.weight ?? null };
}

export const RANGES = { '7d': 7, '30d': 30, '90d': 90, '6m': 182, '1y': 365 };
export function rangeDates(range, days, today, custom = {}) {
  if (RANGES[range]) return { from: addDays(today, 1 - RANGES[range]), to: today };
  if (range === 'all') return { from: days[0]?.date || today, to: today };
  const to = custom.to || today;
  const from = custom.from || days[0]?.date || to;
  return from <= to ? { from, to } : { from: to, to: from };
}

export function weightStats(list, goal, body, today) {
  const days = dayValues(list);
  if (!days.length) return null;
  const first = days[0].weight;
  const current = days.at(-1).weight;
  const average = averageAt(days, today);
  const monthAgo = averageAt(days, addDays(today, -30));
  const all = list.map((w) => w.lb);
  let remaining = null;
  let reached = false;
  let progress = null;
  if (goal && goal.start != null) {
    const { target, start } = goal;
    reached = start > target ? current <= target : start < target ? current >= target : Math.abs(current - target) < 0.5;
    remaining = reached ? 0 : Math.abs(current - target);
    progress = reached ? 100 : start === target ? 0 : Math.round(Math.min(100, Math.max(0, ((current - start) / (target - start)) * 100)));
  }
  return {
    first, current, average, target: goal?.target ?? null, remaining, reached, progress,
    total: days.length > 1 ? current - first : null,
    percent: days.length > 1 ? ((current - first) / first) * 100 : null,
    perWeek: weightTrend(body, today).perWeek,
    month: average === null || monthAgo === null ? null : average - monthAgo,
    highest: Math.max(...all),
    lowest: Math.min(...all),
  };
}

// A plain sentence that tells an ordinary daily swing from a trend.
export function trendText(days, body, today, unit = 'lb') {
  const show = (lb) => `${shownWeight(Math.abs(lb), unit)} ${unit}`;
  const usual = unit === 'kg' ? '1 kg' : '2 lb';
  let swing = '';
  if (days.length > 1) {
    const [before, last] = days.slice(-2);
    const change = last.weight - before.weight;
    if (daysBetween(before.date, last.date) <= 3 && Math.abs(change) >= 0.05) {
      swing = ` Your last change, ${change > 0 ? 'up' : 'down'} ${show(change)}, ${Math.abs(change) <= SWING * before.weight ? 'is within a normal day-to-day swing' : 'is bigger than a usual daily swing, so see what the next few days show'}.`;
    }
  }
  const { perWeek, count } = weightTrend(body, today);
  if (perWeek === null) return `Not enough data yet to see a trend. It needs 4 weigh-ins over 10 days or more. A change of about ${usual} from one day to the next is usually water and food.${swing}`;
  const rate = Math.abs(perWeek) < 0.25
    ? 'Your weight is holding about steady'
    : `Your trend is ${perWeek < 0 ? 'down' : 'up'} about ${show(perWeek)} a week`;
  return `${rate}, from ${count} days of weigh-ins in the last 4 weeks. That is an estimate; single days move up and down around it.${swing}`;
}

// Weight beside food, training and sleep for the same days. null = not enough logged.
export function compare({ days, food = [], sessions = [], sets = [], health = [], daily = [], exercises, proteinTarget = null }, from, to, today) {
  const span = daysBetween(from, to) + 1;
  const need = Math.min(7, Math.ceil(span * 0.5));
  const inside = (r) => r.date >= from && r.date <= to;

  const weighed = days.filter(inside);
  const enough = weighed.length >= 4 && daysBetween(weighed[0].date, weighed.at(-1).date) >= 10;
  const weight = enough ? averageAt(days, weighed.at(-1).date) - averageAt(days, weighed[0].date) : null;

  const totals = {};
  // Today's food is unfinished, so it is left out.
  for (const f of food.filter((r) => inside(r) && r.date < today)) {
    totals[f.date] ||= { kcal: 0, protein: 0 };
    totals[f.date].kcal += f.kcal || 0;
    totals[f.date].protein = f.protein == null || totals[f.date].protein === null ? null : totals[f.date].protein + f.protein; // unknown, never zero
  }
  const eaten = Object.values(totals);
  const fed = eaten.length >= need;
  const known = eaten.filter((d) => d.protein !== null);

  const done = sessions.filter((s) => s.status === 'done' && inside(s));
  const ids = new Set(done.map((s) => s.id));
  const lifted = sets.filter((s) => ids.has(s.sessionId)).reduce((n, s) => n + setVolume(s, exercises[s.exId]), 0);

  const watch = health.filter((r) => inside(r) && r.sleepHours > 0).map((r) => r.sleepHours);
  const rated = daily.filter((r) => inside(r) && r.sleep > 0).map((r) => r.sleep);
  return {
    need,
    weight,
    weighDays: weighed.length,
    foodDays: eaten.length,
    kcal: fed ? mean(eaten.map((d) => d.kcal)) : null,
    protein: fed && proteinTarget && known.length ? { hit: known.filter((d) => d.protein >= proteinTarget).length, of: known.length } : null,
    workouts: done.length,
    volume: done.length >= 2 && lifted > 0 ? lifted : null,
    sleepHours: watch.length >= need ? mean(watch) : null,
    sleepRating: rated.length >= need ? mean(rated) : null,
  };
}

// ---------- measurements ----------
// Reads the measurement form. An empty box keeps what is saved.
// Returns {row} to save, or {error} as a plain sentence.
export function planMeasures(old, date, texts, source) {
  const row = { weight: null, waist: null, ...old, id: date, date };
  let typed = 0;
  for (const [key, label, unit] of MEASURES) {
    const value = readMeasure(texts[key] ?? '', key);
    if (value === undefined) return { error: `${label} must be from ${LIMITS[key][0]} to ${LIMITS[key][1]}${unit === '%' ? ' percent' : ' inches'}.` };
    if (value === null) continue;
    typed++;
    row[key] = value;
  }
  const fat = readMeasure(texts.bodyFat ?? '', 'bodyFat') !== null;
  if (source && !FAT_SOURCES.includes(source)) return { error: 'Pick where the body fat number came from.' };
  if (fat && !source && !old?.bodyFatSource) return { error: 'Pick where the body fat number came from.' };
  if (source && row.bodyFat != null) {
    row.bodyFatSource = source;
    if (source !== old?.bodyFatSource) typed++;
  }
  return typed ? { row } : { error: 'Enter at least one measurement.' };
}

// Removes a date's measurements but keeps its weight. Returns the row, or null to delete the row.
export function clearMeasures(row) {
  const next = { ...row, waist: null };
  for (const [key] of MEASURES.slice(1)) delete next[key];
  delete next.bodyFatSource;
  return next.weight != null ? next : null;
}

// Per measurement: latest value, and change since the first one saved.
export function measureChanges(body) {
  const rows = [...body].sort((a, b) => a.date.localeCompare(b.date));
  return MEASURES.map(([key, label, unit]) => {
    const has = rows.filter((r) => r[key] > 0);
    const latest = has.at(-1);
    return { key, label, unit, latest: latest?.[key] ?? null, date: latest?.date ?? null, since: has[0]?.date ?? null,
      change: has.length > 1 ? round1(latest[key] - has[0][key]) : null, source: key === 'bodyFat' ? latest?.bodyFatSource ?? null : null };
  });
}
