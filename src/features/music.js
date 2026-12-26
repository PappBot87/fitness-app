// Spotify controls on the workout screen and the one-time setup in Settings.
// All requests run in the background, so a slow connection never holds up saving a set.
import * as spotify from '../spotify.js';

const MESSAGES = {
  offline: 'No internet. Your workout still saves.',
  nodevice: 'Open Spotify, start a song, then come back.',
  refused: 'Spotify refused that. Skips can be blocked at the end of a list. Check that your account has Premium.',
  busy: 'Spotify is busy. Try again in a moment.',
  signin: 'Your Spotify sign-in ended. Connect again in Settings.',
  setup: 'Spotify did not accept the setup. Check the Client ID in Settings.',
};

export default function setup(ctx) {
  let now = null;
  let lists = null;
  let message = '';
  let quietUntil = 0;
  let busy = false;

  const body = () => {
    if (!spotify.connected()) return '';
    const button = (action, label, text) => `<button data-do="music.${action}" aria-label="${label}">${text}</button>`;
    return `<div class="r"><h3>Spotify</h3><a class="btn" href="${ctx.esc(/^https:\/\/open\.spotify\.com\//.test(now?.link) ? now.link : 'https://open.spotify.com/')}" target="_blank" rel="noopener">OPEN SPOTIFY</a></div>
      <p>${now ? `<b>${ctx.esc(now.title)}</b><br><span class="s">${ctx.esc(now.artist)}</span>` : '<span class="s">Nothing playing yet.</span>'}</p>
      <div class="chips">${button('previous', 'Previous song', 'Back')}${now?.playing ? button('pause', 'Pause music', 'Pause') : button('play', 'Play music', 'Play')}${button('next', 'Next song', 'Skip')}</div>
      ${lists?.length ? `<label class="f"><span>Playlist</span><select data-change="music.playlist" style="max-width:65%"><option value="">Choose</option>${lists.map((p, i) => `<option value="${i}">${ctx.esc(p.name)}</option>`).join('')}</select></label>` : ''}
      ${message ? `<p class="why" role="status">${message}</p>` : ''}`;
  };
  const card = () => document.getElementById('music');
  // Changes only this card; the rest of the page and anything being typed stays put.
  const draw = () => {
    const el = card();
    if (!el || el.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
    const focused = el.contains(document.activeElement) ? document.activeElement.dataset.do : null;
    el.innerHTML = body();
    el.hidden = !el.innerHTML;
    if (focused) (el.querySelector(`[data-do="${focused}"]`) || el.querySelector('.chips button:nth-child(2)'))?.focus();
  };
  const failed = (err) => {
    message = MESSAGES[err.code] || MESSAGES.busy;
    if (err.wait) quietUntil = Date.now() + err.wait * 1000;
    if (err.code === 'nodevice') now = null;
  };

  async function refresh() {
    if (busy || !card() || !spotify.connected() || document.visibilityState !== 'visible' || Date.now() < quietUntil) return;
    busy = true;
    try {
      now = await spotify.nowPlaying();
      lists ??= await spotify.playlists();
      message = '';
    } catch (err) { failed(err); }
    busy = false;
    draw();
  }
  async function send(name, arg) {
    if (Date.now() < quietUntil) return;
    try {
      await spotify.commands[name](arg);
      message = '';
      if (now && (name === 'play' || name === 'pause')) now.playing = name === 'play';
      draw();
      setTimeout(refresh, 700); // Spotify needs a moment before it reports the new song
    } catch (err) { failed(err); draw(); }
  }

  ctx.addCard('workout', 10, () => { setTimeout(() => { if (!now && !message) refresh(); }); const html = body(); return `<div class="c" id="music" ${html ? '' : 'hidden'}>${html}</div>`; });
  setInterval(refresh, 10000);
  document.addEventListener('visibilitychange', refresh);

  ctx.addCard('settings', 10, () => `<h2>Spotify</h2><div class="c" id="music-setup">${spotify.connected()
    ? '<p class="ok">Connected. The controls are on the workout screen.</p><button data-do="music.disconnect">Disconnect</button>'
    : `<p class="s">Needs Spotify Premium and internet. You make a free personal app with Spotify once.</p>
      <ol class="s"><li>Open <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">Spotify's developer page</a> and create an app. Choose Web API.</li><li>For the Redirect URI, paste this exactly: <b style="overflow-wrap:anywhere">${ctx.esc(spotify.redirectUri())}</b></li><li>Copy the Client ID it gives you and paste it here. Never paste the Client secret.</li></ol>
      <button data-do="music.copy">Copy Redirect URI</button>
      <label class="s">Client ID<input type="text" id="music-id" autocomplete="off" autocapitalize="off" style="width:100%" value="${ctx.esc(spotify.clientId())}"></label>
      ${ctx.active() ? '<p class="s">Finish your workout before connecting.</p>' : '<button class="go" data-do="music.connect">Connect Spotify</button>'}`}<p id="music-note" class="why" role="status"></p></div>`);

  const note = (text) => { document.getElementById('music-note').textContent = text; };
  ctx.addActions({
    'music.play'() { send('play'); },
    'music.pause'() { send('pause'); },
    'music.next'() { send('next'); },
    'music.previous'() { send('previous'); },
    async 'music.copy'() { try { await navigator.clipboard.writeText(spotify.redirectUri()); note('Copied.'); } catch { note('Press and hold the address above to copy it.'); } },
    async 'music.connect'() {
      const id = document.getElementById('music-id').value.trim();
      if (!/^[0-9a-f]{32}$/i.test(id)) return note('That does not look like a Client ID. It has 32 letters and numbers.');
      await spotify.signIn(id);
    },
    'music.disconnect'() { spotify.disconnect(); now = lists = null; message = ''; ctx.render(); },
  });
  ctx.addChanges({ 'music.playlist'(_, input) { const p = lists?.[Number(input.value)]; if (input.value !== '' && p) { input.blur(); send('playlist', p.uri); } } });
}

// Called once after the app has opened. True, false or a message; null on a normal start.
export async function finishSignIn() {
  try {
    const ok = await spotify.finishSignIn();
    return ok === null ? null : ok ? 'Spotify is connected. The controls are on the workout screen.' : 'Spotify was not connected.';
  } catch (err) { return MESSAGES[err.code] || MESSAGES.busy; }
}
