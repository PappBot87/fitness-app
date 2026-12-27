// Shared pieces of the interface. Pure functions that return HTML.
import { icon, mark } from './icons.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export { icon, mark };

// Top bar of the five main screens.
export const appHeader = ({ bell = false, dot = false } = {}) => `<header class="head">${mark(30)}<span class="word">FitApp</span>
  ${bell ? `<button class="icon ${dot ? 'dot' : ''}" data-do="notices.open" aria-label="Notifications">${icon('bell', 25)}</button>` : ''}
  <button class="icon" data-do="go:settings" aria-label="Settings">${icon('user-round', 25)}</button></header>`;

export const backHeader = (title, action = '', end = '', tag = 'h1') => `<header class="back"><button class="icon" data-do="${action || 'back'}" aria-label="Back">${icon('chevron-left', 27)}</button><${tag} class="t">${esc(title)}</${tag}>${end}</header>`;

// Segmented control. items = [[value, label]].
export const segmented = (action, items, on, label = '') => `<div class="seg" role="group" aria-label="${esc(label)}">${items.map(([v, l]) => `<button class="${v === on ? 'on' : ''}" aria-pressed="${v === on}" data-do="${action}:${v}">${l}</button>`).join('')}</div>`;

// A select that looks like the mockup's rounded picker.
export const picker = (change, options, value, { label = '', iconName = '' } = {}) => {
  const current = options.find(([v]) => v === value) || options[0] || ['', ''];
  return `<label class="pick">${iconName ? icon(iconName, 24) : ''}<span>${esc(current[1])}</span>${icon('chevron-down', 22)}<select data-change="${change}" aria-label="${esc(label)}">${options.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
};

export const progressBar = (share, label = '') => `<div class="bar" role="img" aria-label="${esc(label)}"><i style="width:${Math.max(0, Math.min(100, (share || 0) * 100)).toFixed(1)}%"></i></div>`;

// Metric row on Today. share null = no bar, with a short reason instead.
export const metricRow = ({ iconName, value, unit, share = null, none = '', action }) => `<button class="metric" data-do="${action}">${icon(iconName, 26)}<span><b>${value}</b> <span>${unit}</span></span>${share === null ? `<span class="none">${none}</span>` : progressBar(share, `${Math.round(share * 100)} percent of target`)}</button>`;

export const setting = (label, control) => `<label class="f"><span>${label}</span>${control}</label>`;

// ---------- line chart ----------
// lines: [{points:[{x, y, label}], main, thin}], x and y are numbers. Gaps stay gaps: only given points are drawn.
// The main line gets the gradient and touch inspection (see ui/chart-touch.js).
let nextId = 0;
export function niceTicks(low, high, count = 5) {
  if (!(high > low)) { low -= 1; high += 1; }
  const rough = (high - low) / (count - 1);
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough - 1e-9);
  const from = Math.floor(low / step) * step;
  const ticks = [];
  for (let v = from; v < high + step - 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

export function lineChart({ lines, xTicks, unit = '', height = 210, reference = null, color = '#c36df0', label = 'Chart', dots = true, tip = true, count = 5 }) {
  const all = lines.flatMap((l) => l.points);
  if (!all.length) return '';
  const main = lines.find((l) => l.main) || lines[0];
  const ys = [...all.map((p) => p.y), ...(reference ? [reference.y] : [])];
  const ticks = niceTicks(Math.min(...ys), Math.max(...ys), count);
  const [lo, hi] = [ticks[0], ticks.at(-1)];
  const [x0, x1] = [Math.min(...all.map((p) => p.x), ...xTicks.map((t) => t.x)), Math.max(...all.map((p) => p.x), ...xTicks.map((t) => t.x))];
  const [L, R, T, B] = [30, 344, 42, height - 24];
  const X = (x) => +(x1 === x0 ? (L + R) / 2 : L + ((x - x0) / (x1 - x0)) * (R - L)).toFixed(1);
  const Y = (y) => +(B - ((y - lo) / (hi - lo)) * (B - T)).toFixed(1);
  const id = `ch${nextId++}`;
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x)} ${Y(p.y)}`).join('');
  const last = main.points.at(-1);
  const tipFor = (p) => {
    const x = Math.max(L + 28, Math.min(R - 22, X(p.x)));
    const y = Y(p.y);
    return `<g class="tip" style="pointer-events:none"><rect x="${x - 34}" y="${y - 52}" width="68" height="38" rx="8" fill="#17171d" stroke="#5a5a68"/><path d="M${X(p.x) - 5} ${y - 14.500}l5 6l5-6" fill="#17171d" stroke="#5a5a68"/><text x="${x}" y="${y - 38}" text-anchor="middle" font-size="10">${esc(p.label)}</text><text x="${x}" y="${y - 22}" text-anchor="middle" font-size="13" font-weight="650" fill="#fff" style="fill:#fff">${esc(p.text ?? `${p.y} ${unit}`)}</text></g>`;
  };
  const data = esc(JSON.stringify(main.points.map((p) => [X(p.x), Y(p.y), p.label, p.text ?? `${p.y} ${unit}`])));
  return `<svg class="chart" viewBox="0 0 352 ${height}" role="img" aria-label="${esc(label)}" data-points="${data}">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".5"/><stop offset="1" stop-color="${color}" stop-opacity=".04"/></linearGradient></defs>
    ${ticks.map((v) => `<path d="M${L} ${Y(v)}H${R}" stroke="#fff" stroke-opacity=".13"/><text x="${L - 7}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    ${xTicks.map((t, i) => `<path d="M${X(t.x)} ${T}V${B}" stroke="#fff" stroke-opacity=".1"/><text x="${X(t.x)}" y="${height - 6}" text-anchor="${i === 0 && X(t.x) < L + 10 ? 'start' : i === xTicks.length - 1 && X(t.x) > R - 10 ? 'end' : 'middle'}">${esc(t.label)}</text>`).join('')}
    ${reference ? `<path d="M${L} ${Y(reference.y)}H${R}" stroke="#8bf0a5" stroke-opacity=".7" stroke-dasharray="4 4"/><text x="${L + 4}" y="${Y(reference.y) - 5}" style="fill:#8bf0a5">${esc(reference.label)}</text>` : ''}
    ${main.points.length > 1 ? `<path d="${path(main.points)}L${X(last.x)} ${B}L${X(main.points[0].x)} ${B}Z" fill="url(#${id})"/>` : ''}
    ${lines.map((l) => `<path d="${path(l.points)}" fill="none" stroke="${l.color || (l === main ? color : '#fff')}" stroke-opacity="${l === main ? 1 : 0.4}" stroke-width="${l === main ? 2.2 : 1}" stroke-linejoin="round" stroke-linecap="round"/>${(l === main ? dots && l.points.length <= 14 : l.points.length <= 40) ? l.points.map((p) => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${l === main ? 3 : 1.7}" fill="${l === main ? color : '#fff'}" fill-opacity="${l === main ? 1 : 0.55}"/>`).join('') : ''}`).join('')}
    <circle class="pin" cx="${X(last.x)}" cy="${Y(last.y)}" r="4.500" fill="${color}" stroke="#fff" stroke-width="2"/>${tip ? tipFor(last) : ''}</svg>`;
}

// Touch or drag a chart to inspect it. Call once.
export function watchCharts() {
  const move = (e) => {
    const svg = e.target.closest?.('svg[data-points]');
    if (!svg || !(e.pointerType !== 'mouse' || e.buttons || e.type === 'pointerdown')) return;
    const pts = JSON.parse(svg.dataset.points);
    const box = svg.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 352;
    const [px, py, label, text] = pts.reduce((a, b) => (Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a));
    const pin = svg.querySelector('.pin');
    pin.setAttribute('cx', px); pin.setAttribute('cy', py);
    const tip = svg.querySelector('.tip');
    if (!tip) return;
    const cx = Math.max(58, Math.min(322, px));
    const [rect, arrow, a, b] = tip.children;
    rect.setAttribute('x', cx - 34); rect.setAttribute('y', py - 52);
    arrow.setAttribute('d', `M${px - 5} ${py - 14.5}l5 6l5-6`);
    a.setAttribute('x', cx); a.setAttribute('y', py - 38); a.textContent = label;
    b.setAttribute('x', cx); b.setAttribute('y', py - 22); b.textContent = text;
  };
  document.addEventListener('pointerdown', move);
  document.addEventListener('pointermove', move);
}
