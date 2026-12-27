// One bottom sheet at a time. The content is drawn again after every render, so it never shows stale data.
const el = () => document.getElementById('sheet');
let draw = null;
let onClose = null;

export const sheetOpen = () => Boolean(draw);
export function openSheet(html, closed = null) {
  draw = html;
  onClose = closed;
  el().innerHTML = `<div class="panel">${draw()}</div>`;
  if (!el().open) el().showModal();
  el().querySelector('.panel').scrollTop = 0;
  document.activeElement?.blur?.();
}
export function redrawSheet() {
  if (!draw) return;
  const top = el().querySelector('.panel')?.scrollTop || 0;
  const open = new Set([...el().querySelectorAll('details[open]')].map((d) => d.dataset.key));
  el().innerHTML = `<div class="panel" style="animation:none">${draw()}</div>`;
  el().querySelectorAll('details').forEach((d) => { if (open.has(d.dataset.key)) d.open = true; });
  el().querySelector('.panel').scrollTop = top;
}
export function closeSheet() {
  if (!draw) return;
  draw = null;
  if (el().open) el().close();
  el().innerHTML = '';
  const f = onClose;
  onClose = null;
  f?.();
}
export function watchSheet() {
  el().addEventListener('click', (e) => { if (e.target === el()) closeSheet(); });
  el().addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
}
