// Exercise demonstrations: small previews, and the full player with cues and details.
import { byId, EXERCISES } from '../exercises.js';
import { figure } from '../figures.js';
import { mediaFor } from '../media.js';
import { GUIDES } from '../guides.js';
import { icon, esc, backHeader } from '../ui/parts.js';

// The two positions of a drawing. The player fades between them.
export const poses = (e, both = false) => (e.img
  ? `<img class="pose" src="assets/ex/${e.img}-relaxation.svg" alt="${esc(e.name)}, first position">${both ? `<img class="pose" style="opacity:0" src="assets/ex/${e.img}-tension.svg" alt="${esc(e.name)}, second position">` : ''}`
  : `<div class="pose" role="img" aria-label="${esc(e.name)}, first position">${figure(e.art, 0)}</div>${both ? `<div class="pose" style="opacity:0" role="img" aria-label="${esc(e.name)}, second position">${figure(e.art, 1)}</div>` : ''}`);
// Once videos are on, the card shows YouTube's own still over the drawing. If it cannot load, the drawing is there.
export const videosOn = () => localStorage.getItem('videos') === 'on' && navigator.onLine;
const stillOf = (m) => `<img class="still" data-still="1" src="https://i.ytimg.com/vi/${esc(m.videoId)}/${m.still || 'hq1'}.jpg" alt="" referrerpolicy="no-referrer">`;
export const media = (e) => {
  const m = mediaFor(e);
  if (m.kind === 'youtube' && videosOn()) return `${poses(e)}${stillOf(m)}`;
  return m.poster ? `<img src="${esc(m.poster)}" alt="" style="width:100%;height:100%;object-fit:cover">` : poses(e);
};

// A play button only where a real video opens.
export const hasVideo = (e) => mediaFor(e).kind !== 'drawing' && (mediaFor(e).kind !== 'youtube' || videosOn());
const LOOP = 4; // seconds for one repetition of a drawing
export default function setup(ctx) {
  let id = null;
  let t = 0;
  let playing = false;
  let speed = 1;
  let video = false; // the embedded player was asked for
  let frame = 0;
  let before = 0;

  const $ = (x) => document.getElementById(x);
  // The embedded player takes commands and reports its time by message, so our own controls below it work.
  const HOST = 'https://www.youtube-nocookie.com';
  let yt = null; // { m, len, time, ready }
  const frameOf = () => document.querySelector('#stage iframe');
  const say = (func, ...args) => frameOf()?.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), HOST);
  const seek = (s) => { yt.time = s; say('seekTo', yt.m.start + s, true); };
  function hello() {
    if (!yt || yt.ready || !frameOf()) return;
    frameOf().contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), HOST);
    setTimeout(hello, 400);
  }
  addEventListener('message', (ev) => {
    if (ev.origin !== HOST || !yt || ev.source !== frameOf()?.contentWindow) return;
    let info; let event;
    try { ({ event, info } = JSON.parse(ev.data)); } catch { return; }
    if (event === 'onError') { video = false; yt = null; play(false); ctx.notify('The video could not play. Here is the drawing.'); ctx.render(); return; }
    if (!yt.ready) { yt.ready = true; say('unloadModule', 'captions'); if (speed !== 1) say('setPlaybackRate', speed); }
    if (typeof info?.playerState === 'number' && info.playerState !== 3) { playing = info.playerState === 1; showPlaying(); if (playing) say('unloadModule', 'captions'); if (info.playerState === 0) { seek(0); say('playVideo'); } }
    if (typeof info?.currentTime === 'number') {
      yt.time = Math.max(0, info.currentTime - yt.m.start);
      if (yt.time >= yt.len) seek(0); // loop the repetitions, without the title card
      if ($('scrub') && document.activeElement !== $('scrub')) $('scrub').value = yt.time;
      if ($('stamp')) $('stamp').textContent = `${stamp(yt.time)} / ${stamp(yt.len)}`;
    }
  });
  function showPlaying() {
    const button = $('playpause');
    if (button) { button.innerHTML = icon(playing ? 'pause' : 'play', 24); button.setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
  }

  const stamp = (s) => `0:${String(Math.floor(s)).padStart(2, '0')}`;
  function draw() {
    const [a, b] = document.querySelectorAll('#stage .pose');
    if (!a || !b) return;
    // Hold each end, move smoothly between them.
    const wave = Math.max(0, Math.min(1, (0.5 - 0.5 * Math.cos((t / LOOP) * 2 * Math.PI)) * 1.5 - 0.25));
    a.style.opacity = 1 - wave; b.style.opacity = wave;
    if ($('scrub')) { $('scrub').value = t; $('stamp').textContent = `${stamp(t)} / ${stamp(LOOP)}`; }
  }
  function loop(now) {
    if (!playing || !$('stage')) { playing = false; return; }
    t = (t + ((now - before) / 1000) * speed) % LOOP;
    before = now;
    draw();
    frame = requestAnimationFrame(loop);
  }
  function play(on) {
    playing = on;
    cancelAnimationFrame(frame);
    if (on) { before = performance.now(); frame = requestAnimationFrame(loop); }
    showPlaying();
  }

  function stage(e, m) {
    if (m.kind === 'youtube' && video) {
      const p = new URLSearchParams({ enablejsapi: 1, controls: 0, playsinline: 1, rel: 0, autoplay: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1, mute: 1, start: Math.floor(m.start), origin: location.origin });
      return `${stillOf(m)}<iframe title="${esc(e.name)} video" src="${HOST}/embed/${esc(m.videoId)}?${p}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    }
    if (m.kind === 'file') return `<video src="${esc(m.src)}" data-clip="${e.id}" autoplay loop muted playsinline controls aria-label="${esc(e.name)} video"></video>`;
    return poses(e, true);
  }

  ctx.addView('demo', () => {
    const e = byId[id];
    if (!e) return null;
    const m = mediaFor(e);
    const g = GUIDES[id] || {};
    const live = m.kind === 'youtube' && video;
    const len = live ? m.end - m.start : LOOP;
    if (live) setTimeout(hello, 300);
    const block = (title, text) => (text?.length ? `<div><h3>${title}</h3>${Array.isArray(text) ? `<ul class="s">${text.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="s">${esc(text)}</p>`}</div>` : '');
    return `${backHeader(e.name)}<div class="in" style="padding-top:8px"><div class="player" id="player"><div class="stage${live ? ' wide-video' : ''}" id="stage">${stage(e, m)}</div>
      ${m.kind !== 'file' ? `<div class="ctrl"><button class="icon" id="playpause" data-do="demo.toggle" aria-label="Play">${icon('play', 24)}</button><span id="stamp">${stamp(live ? 0 : t)} / ${stamp(len)}</span><input id="scrub" type="range" min="0" max="${len - 0.01}" step="0.01" value="${live ? 0 : t}" aria-label="Position in the movement"><button class="pill" data-do="demo.speed" aria-label="Playback speed">${speed}x</button><button class="icon" data-do="demo.full" aria-label="Full screen">${icon('maximize', 22)}</button></div>` : ''}</div>
      ${m.kind === 'youtube' && !video ? (navigator.onLine ? `<button data-do="demo.video">${icon('play', 20)} Watch the video</button><p class="s">Plays here from YouTube, which may show ads or collect data.</p>` : '<p class="s">The video needs internet. The drawing works offline.</p>') : ''}
      ${live ? '<button class="link" data-do="demo.drawing">Show the drawing instead</button>' : ''}
      <h2>Form cues</h2><div>${e.cues.map((c) => `<p class="cue">${icon('check', 24)}<span>${esc(c)}</span></p>`).join('')}</div>${e.drawing && !live ? `<p class="s">${esc(e.drawing)}</p>` : ''}
      <button class="ghost" data-do="back">${ctx.active() ? 'Back to workout' : 'Back'}</button>
      ${GUIDES[id] ? `<details data-key="guide-${id}"><summary>More about this move</summary><div class="in" style="padding:0 0 8px">${block('Setup', g.setup)}${block('Movement', g.move)}${block('Breathing', g.breathing)}${block('Common mistakes', g.mistakes)}${block('Main muscles', g.primary)}${block('Helping muscles', g.secondary)}${block('Make it easier or harder', g.options)}${block('If your shoulder is sensitive', g.shoulder)}</div></details>` : ''}
      <p class="s">Demo: ${m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.provider)}</a>` : esc(m.provider)}, ${esc(m.licence)}. General guidance, not medical advice.</p></div>`;
  });

  function openVideo() { const m = mediaFor(byId[id]); video = true; playing = false; speed = 1; yt = { m, len: m.end - m.start, time: 0, ready: false }; }
  ctx.addActions({
    demo(exId) {
      id = exId; t = 0; speed = 1;
      video = false; yt = null;
      if (mediaFor(byId[id]).kind === 'youtube' && videosOn()) openVideo();
      ctx.go('demo');
      if (!video && !matchMedia('(prefers-reduced-motion: reduce)').matches) play(true);
    },
    'demo.toggle': () => (yt ? say(playing ? 'pauseVideo' : 'playVideo') : play(!playing)),
    'demo.speed'() { speed = speed === 1 ? 0.5 : 1; if (yt) say('setPlaybackRate', speed); document.querySelector('[data-do="demo.speed"]').textContent = `${speed}x`; },
    'demo.full'() { if (document.fullscreenElement) document.exitFullscreen(); else $('player').requestFullscreen?.(); },
    'demo.video'() { localStorage.setItem('videos', 'on'); play(false); openVideo(); ctx.render(); },
    'demo.drawing'() { localStorage.removeItem('videos'); video = false; yt = null; playing = false; ctx.render(); play(true); },
  });
  document.addEventListener('input', (ev) => { if (ev.target.id === 'scrub') { if (yt) { seek(Number(ev.target.value)); return; } play(false); t = Number(ev.target.value); draw(); } });
  // A clip that cannot play goes back to the drawing.
  document.addEventListener('error', (ev) => { if (ev.target.dataset?.still) { ev.target.remove(); return; } const x = ev.target.dataset?.clip; if (x) ev.target.parentElement.innerHTML = poses(byId[x], true); }, true);

  // ---------- library ----------
  let query = '';
  const groups = [['Home', (e) => !e.needs.includes('gym') && ['lb', 'bw', 'sec'].includes(e.unit)], ['Gym', (e) => e.needs.includes('gym')], ['Warm-up, cardio and cooldown', (e) => ['min', 'move'].includes(e.unit)]];
  const results = () => groups.map(([name, test]) => {
    const list = EXERCISES.filter((e) => test(e) && e.name.toLowerCase().includes(query.toLowerCase()));
    return list.length ? `<h2>${name}</h2><div class="c" style="gap:0;padding:4px 14px">${list.map((e) => `<div class="r item"><button class="grow link" style="color:var(--ink);justify-content:flex-start;padding:0;text-align:left;font-weight:500" data-do="demo:${e.id}">${esc(e.name)}</button>${ctx.S.sets.some((s) => s.exId === e.id) ? `<button class="icon" data-do="history:${e.id}" aria-label="History of ${esc(e.name)}">${icon('history', 21)}</button>` : ''}${icon('chevron-right', 20)}</div>`).join('')}</div>` : '';
  }).join('') || '<p class="s">No exercise with that name.</p>';
  ctx.addView('library', () => `${backHeader('Exercise library')}<div class="in" style="padding-top:8px"><label class="pick">${icon('search', 22)}<input id="library-search" type="text" class="wide" style="border:0;background:none;outline:0;padding:0" placeholder="Search exercises" aria-label="Search exercises" value="${esc(query)}"></label><div id="library-list" class="in" style="padding:0">${results()}</div></div>`);
  document.addEventListener('input', (ev) => { if (ev.target.id === 'library-search') { query = ev.target.value; $('library-list').innerHTML = results(); } });
}
