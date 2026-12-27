// Exercise media registry. One entry per exercise that has something better than the built-in drawing.
// Every exercise without an entry shows its drawing (provider "Everkinetic" or "FitApp"), and `needs` says why.
//   { provider, kind: 'youtube' | 'file', videoId | src, url, start, end, licence, alt, status, checked, variation }
// kind 'youtube' uses YouTube's own embedded player (its terms allow embedding; nothing is copied or stored).
// start and end (seconds) loop only the repetitions, without title cards.
// status: 'approved' (Steve said yes) or 'review' (frames checked against the cues, waiting for Steve's look).
const yt = (provider, videoId, start, end, variation) => ({ provider: `${provider} on YouTube`, kind: 'youtube', videoId, start, end, variation, url: `https://www.youtube.com/watch?v=${videoId}`, licence: 'played with YouTube\'s embedded player', status: 'approved', checked: '2026-12-26' });

export const MEDIA = {
  'squat-bench': yt('My PT Hub', 'Hubihzon0Vw', 2, 14, 'Dumbbells at the sides, light touch on a flat bench, side view'),
  'flat-press': yt('OPEX Fitness', 'Q7omzf7Bt1I', 0, 8, 'Palms in (neutral grip), flat bench'),
  'one-arm-row': yt('Renaissance Periodization', 'DMo3HJoawrU', 0, 12, 'Same-side knee and hand on the bench'),
  'db-deadlift': yt('OPEX Fitness', '6USOovx8pYI', 0, 12, 'Romanian deadlift: soft knees, hips back, weights close to the legs'),
  'db-curl': yt('OPEX Fitness', 'l1tXK8CzxB4', 0, 12, 'Standing, both arms together, palms up'),
};

export function mediaFor(e) {
  const m = MEDIA[e.id];
  if (m) return m;
  return e.img
    ? { provider: 'Everkinetic', kind: 'drawing', url: 'https://github.com/everkinetic/data', licence: 'CC BY-SA 4.0', status: 'approved', variation: e.name }
    : { provider: 'FitApp', kind: 'drawing', url: '', licence: 'Made for this app', status: 'approved', variation: e.name };
}
