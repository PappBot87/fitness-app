// Coaching changes: what the plan suggests, why, and your answer. Rules are in src/coach.js.
import { OBJECTIVES, FOCUS, blockOf, outcome, stillActive, plannedFocus } from '../coach.js';
import { weekIndexFor, todayIso } from '../generator.js';
import { icon, esc, backHeader } from '../ui/parts.js';

const STATUS = { proposed: ['Waiting', 'flat'], accepted: ['Accepted', ''], declined: ['Declined', 'flat'], reversed: ['Undone', 'flat'] };

export default function setup(ctx) {
  const week = () => weekIndexFor(ctx.profile().startDate, todayIso());
  const pending = () => ctx.S.changes.filter((c) => c.status === 'proposed' && c.weekIndex === week());
  const when = (ms) => ctx.prettyDate(todayIso(new Date(ms)));

  function card(c, plan) {
    const live = c.weekIndex === week() || (c.status === 'accepted' && stillActive([c], week()).length > 0);
    const [label, tone] = c.auto && c.status === 'accepted' ? ['Applied', ''] : STATUS[c.status];
    const past = c.weekIndex < week() ? outcome(c, plan, ctx.S) : '';
    const buttons = !live ? '' : c.status === 'proposed'
      ? `<div class="r two"><button class="go" data-do="coach.answer:accepted:${esc(c.id.replaceAll(':', '~'))}">Accept</button><button data-do="coach.answer:declined:${esc(c.id.replaceAll(':', '~'))}">Not now</button></div>`
      : c.status === 'accepted' ? `<button data-do="coach.answer:reversed:${esc(c.id.replaceAll(':', '~'))}">Undo this change</button>`
        : c.weekIndex === week() ? `<button data-do="coach.answer:accepted:${esc(c.id.replaceAll(':', '~'))}">Use it after all</button>` : '';
    return `<div class="c change" data-change-id="${esc(c.id)}"><div class="r"><h3 class="grow">${esc(c.what)}</h3>${c.status === 'proposed' ? '' : `<span class="badge ${tone}">${label}</span>`}</div>
      <p class="s">${esc(c.why)}</p>
      <details data-key="change-${esc(c.id)}"><summary>Evidence and what to expect</summary><div class="s" style="display:grid;gap:6px;padding-bottom:6px">
        <p><b>Based on:</b> ${c.evidence.length ? c.evidence.map(esc).join('; ') : 'not much data yet'}.</p><p><b>Expected:</b> ${esc(c.expect)}</p><p><b>Review:</b> ${esc(c.review)}</p>${c.decidedAt ? `<p>You answered on ${esc(when(c.decidedAt))}.</p>` : ''}</div></details>
      ${past ? `<p class="s">${esc(past)}</p>` : ''}${buttons}</div>`;
  }

  ctx.addCard('today', 5, () => {
    const n = pending().length;
    return n ? `<div class="c" style="padding-block:4px"><button class="item" data-do="go:changes">${icon('trending-up', 22)}<span class="grow"><b>${n === 1 ? '1 suggestion' : `${n} suggestions`} for this week</b><br><span class="s">Your plan stays the same until you say yes</span></span>${icon('chevron-right', 20)}</button></div>` : '';
  });
  ctx.noticeSources.push(() => (pending().length ? [['Your plan has suggestions', 'See why, then accept or skip each one.', 'go:changes']] : []));

  ctx.addCard('week', 6, () => {
    const plan = ctx.currentPlan();
    if (!plan) return '';
    const f = FOCUS[plan.focus] || FOCUS.base;
    const n = pending().length;
    return `<div class="c"><div class="r"><h3>${f.name} block</h3><span class="s">Week ${(plan.weekIndex % 4) + 1} of 4</span></div><p class="s">${f.text}</p>
      <button class="item" data-do="go:changes"><span class="grow">Plan changes and history</span>${n ? `<span class="badge">${n} new</span>` : ''}${icon('chevron-right', 20)}</button></div>`;
  });

  ctx.addView('changes', () => {
    if (!ctx.currentPlan()) return null;
    const now = week();
    const all = [...ctx.S.changes].sort((a, b) => b.weekIndex - a.weekIndex || b.at - a.at);
    const waiting = all.filter((c) => c.status === 'proposed' && c.weekIndex === now);
    const current = all.filter((c) => c.weekIndex === now && c.status !== 'proposed');
    const older = all.filter((c) => c.weekIndex < now && c.status !== 'proposed');
    const missed = all.filter((c) => c.weekIndex < now && c.status === 'proposed').length;
    const plans = Object.fromEntries(ctx.S.plans.map((p) => [p.id, p]));
    const list = (rows) => rows.map((c) => card(c, plans[c.planId])).join('');
    const plan = ctx.currentPlan();
    const next = (blockOf(now) + 1) * 4;
    const versions = [...ctx.S.plans].sort((a, b) => b.weekIndex - a.weekIndex);
    const line = (p) => `${(FOCUS[p.focus] || FOCUS.base).name}, ${p.mainSets} sets per main lift, ${p.walkMinutes} min walk`;
    return `${backHeader('Plan changes')}<div class="in" style="padding-top:8px">
      <p class="s">Steps up wait for your yes. Steps that protect you apply at once, and you can undo them.</p>
      ${waiting.length > 1 ? '<button class="ghost" data-do="coach.all">Accept all</button>' : ''}${list(waiting) || '<div class="c"><p>No suggestions waiting.</p><p class="s">New ones can appear when a new week starts.</p></div>'}
      ${current.length ? `<h2>This week</h2>${list(current)}` : ''}
      <h2>Your blocks</h2><div class="c"><p><b>Now: ${(FOCUS[plan.focus] || FOCUS.base).name}</b>, week ${(now % 4) + 1} of 4</p><p class="s">Next in line, from week ${next + 1}: ${FOCUS[plannedFocus(ctx.profile(), next)].name.toLowerCase()}. The app will ask first.</p></div>
      ${older.length || missed ? `<h2>Earlier</h2>${list(older.slice(0, 30))}${missed ? `<p class="s">${missed} earlier ${missed === 1 ? 'suggestion was' : 'suggestions were'} left unanswered, so nothing changed.</p>` : ''}` : ''}
      <h2>Plan versions</h2><div class="c" style="padding-block:4px">${versions.slice(0, 60).map((p) => `<details data-key="version-${p.id}"><summary><span>Week ${p.weekIndex + 1}<br><span class="s">${line(p)}</span></span></summary><div class="s" style="display:grid;gap:8px;padding-bottom:10px">${dayText(p)}
        ${(p.versions || []).map((v, i) => `<p><b>Version ${i + 1}</b>, replaced ${esc(when(v.at))}: ${line(v)}. Reason: ${esc(v.why)}.</p>`).join('')}</div></details>`).join('')}</div></div>`;
  });
  const dayText = (p) => p.days.map((d) => `<p><b>${esc(ctx.prettyDate(d.date))}</b>: ${d.exercises.map((x) => `${esc(ctx.exercise(x.exId))} ${x.sets} × ${x.repMin} to ${x.repMax}`).join(', ')}</p>`).join('');

  ctx.addCard('settings', 2, () => {
    const p = ctx.profile();
    const pick = (key, label, none) => `<label class="f"><span>${label}</span><select data-change="coach.${key}" style="max-width:200px"><option value="">${none}</option>${Object.entries(OBJECTIVES).map(([k, v]) => `<option value="${k}" ${p[key] === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
    return `<h2>What you train for</h2><div class="c">${pick('objective', 'Main goal', 'Not chosen')}${pick('objective2', 'Second goal', 'None')}<p class="s">These choose the 4-week blocks the app suggests.</p></div>`;
  });
  const setGoal = (key) => async (_, input) => { await ctx.setKv('profile', { ...ctx.kv('profile'), [key]: input.value || null }); ctx.render(); };
  ctx.addChanges({ 'coach.objective': setGoal('objective'), 'coach.objective2': setGoal('objective2') });

  const answer = async (id, status) => {
    const c = ctx.S.changes.find((x) => x.id === id);
    if (!c || c.status === status) return;
    await ctx.put('changes', { ...c, status, decidedAt: Date.now() });
    await ctx.rebuildPlan(`${{ accepted: 'you accepted', declined: 'you declined', reversed: 'you undid' }[status]} "${c.what}"`);
  };
  ctx.addActions({
    async 'coach.answer'(status, id) { await answer(id.replaceAll('~', ':'), status); ctx.render(); },
    async 'coach.all'() { for (const c of pending()) await answer(c.id, 'accepted'); ctx.render(); },
  });
}
