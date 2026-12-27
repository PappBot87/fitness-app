// Exercise media registry. One entry per exercise that has something better than the built-in drawing.
// Every exercise without an entry shows its drawing (provider "Everkinetic" or "FitApp"), and `needs` says why.
//   { provider, kind: 'youtube' | 'file', videoId | src, url, start, end, licence, alt, status, checked, variation }
// kind 'youtube' uses YouTube's own embedded player (its terms allow embedding; nothing is copied).
// status: 'approved' (checked frame by frame against the cues) or 'review' (waiting for Steve's look).
export const MEDIA = {};

export function mediaFor(e) {
  const m = MEDIA[e.id];
  if (m) return m;
  return e.img
    ? { provider: 'Everkinetic', kind: 'drawing', url: 'https://github.com/everkinetic/data', licence: 'CC BY-SA 4.0', status: 'approved', variation: e.name }
    : { provider: 'FitApp', kind: 'drawing', url: '', licence: 'Made for this app', status: 'approved', variation: e.name };
}
