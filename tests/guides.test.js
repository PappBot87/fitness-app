import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISES, byId } from '../src/exercises.js';
import { GUIDES, MUSCLES, SOURCES } from '../src/guides.js';

const GROUPS = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Glutes', 'Core', 'Cardio', 'Mobility'];
const text = (v) => typeof v === 'string' && v.trim().length > 0;
const words = (g) => Object.values(g).flat().join(' ').split(/\s+/).filter(Boolean).length;

test('every exercise has a guide and a muscle group, with no extra ids', () => {
  const ids = EXERCISES.map((e) => e.id).sort();
  assert.deepEqual(Object.keys(GUIDES).sort(), ids);
  assert.deepEqual(Object.keys(MUSCLES).sort(), ids);
  for (const id of ids) assert.ok(GROUPS.includes(MUSCLES[id]), `${id}: ${MUSCLES[id]}`);
});

test('required fields are filled', () => {
  for (const [id, g] of Object.entries(GUIDES)) {
    for (const k of ['setup', 'breathing', 'primary', 'secondary']) assert.ok(text(g[k]), `${id} ${k}`);
    for (const [k, min, max] of [['move', 2, 4], ['mistakes', 2, 3], ['options', 2, 2]]) {
      assert.ok(g[k].length >= min && g[k].length <= max && g[k].every(text), `${id} ${k}`);
    }
    assert.ok(g.options[0].startsWith('Easier: ') && g.options[1].startsWith('Harder: '), `${id} options`);
    assert.equal(typeof g.shoulder, 'string', `${id} shoulder`);
    if (byId[id].avoid.includes('shoulder')) assert.ok(text(g.shoulder), `${id} needs a shoulder note`);
  }
});

test('guides stay short', () => {
  for (const [id, g] of Object.entries(GUIDES)) assert.ok(words(g) <= 130, `${id}: ${words(g)} words`);
});

test('sources are https links for known exercises', () => {
  for (const [id, urls] of Object.entries(SOURCES)) {
    assert.ok(byId[id], id);
    assert.ok(urls.length > 0 && urls.every((u) => u.startsWith('https://')), id);
  }
});
