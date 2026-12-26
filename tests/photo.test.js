// The photo estimate backend, with a stand-in for the AI service. No real key, photo or request.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { readAnswer } from '../backend/worker.js';
import { cleanUrl } from '../src/photo-ai.js';

const ORIGIN = 'https://pappbot87.github.io';
const CODE = 'made-up-test-code';
const IMAGE = `/9j/${'A'.repeat(400)}`;
const ANSWER = { is_food: true, name: 'Test bowl', items: ['rice, 1 cup'], kcal: 612.4, kcal_low: 500, kcal_high: 750, protein_g: 31.6 };
const good = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(ANSWER) }], usage: { input_tokens: 1500, output_tokens: 500 } };

function setup({ status = 200, message = good, env = {}, failPut = false } = {}) {
  const store = new Map();
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push({ url, ...options, body: JSON.parse(options.body) }); return new Response(JSON.stringify(message), { status }); };
  const all = { ANTHROPIC_API_KEY: 'made-up-key', APP_CODE: CODE, USAGE: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { if (failPut) throw new Error('full'); store.set(k, v); } }, ...env };
  const send = async (body, { method = 'POST', origin = ORIGIN, code = CODE } = {}) => {
    const res = await worker.fetch(new Request('https://x.workers.dev/', { method, headers: { origin, authorization: `Bearer ${code}` }, body: method === 'POST' ? JSON.stringify(body) : undefined }), all);
    return { status: res.status, headers: res.headers, ...(res.status === 204 ? {} : await res.json()) };
  };
  return { send, calls, store };
}

test('a photo gives a rounded estimate and is counted', async () => {
  const { send, calls, store } = setup();
  const r = await send({ image: IMAGE, note: 'n'.repeat(500) });
  assert.deepEqual([r.status, r.food, r.name, r.kcal, r.low, r.high, r.protein], [200, true, 'Test bowl', 612, 500, 750, 32]);
  assert.equal(calls[0].headers['x-api-key'], 'made-up-key');
  assert.equal(calls[0].body.messages[0].content[0].source.data, IMAGE);
  assert.ok(calls[0].body.messages[0].content[1].text.length < 130);
  assert.ok(!JSON.stringify(r).includes('made-up-key'));
  const state = await send(null, { method: 'GET' });
  assert.equal(state.photos, 1);
  assert.ok(Math.abs(state.spent - 0.016) < 1e-9);
  assert.ok(![...store.values()].some((v) => v.includes('/9j/')), 'no photo is stored');
});

test('strangers, wrong codes and missing settings never reach the AI service', async () => {
  const { send, calls } = setup();
  assert.equal((await send({ image: IMAGE }, { origin: 'https://example.com' })).status, 403);
  assert.equal((await send({ image: IMAGE }, { code: 'wrong-code-here' })).error, 'code');
  for (const env of [{ ANTHROPIC_API_KEY: '' }, { USAGE: undefined }, { APP_CODE: 'short' }, { APP_CODE: undefined }]) {
    const other = setup({ env });
    assert.equal((await other.send({ image: IMAGE }, { code: env.APP_CODE ?? 'undefined' })).error, 'setup');
    assert.equal(other.calls.length, 0);
  }
  assert.equal(calls.length, 0);
});

test('the monthly and daily caps stop spending', async () => {
  const a = setup({ env: { MONTHLY_CAP_USD: '0.03' } });
  assert.equal((await a.send({ image: IMAGE })).status, 200);
  assert.equal((await a.send({ image: IMAGE })).status, 200);
  assert.equal((await a.send({ image: IMAGE })).error, 'budget');
  assert.equal(a.calls.length, 2);
  const b = setup({ env: { DAILY_PHOTOS: '1' } });
  await b.send({ image: IMAGE });
  assert.equal((await b.send({ image: IMAGE })).error, 'daily');
  assert.equal(b.calls.length, 1);
  const c = setup({ env: { MONTHLY_CAP_USD: '0' } });
  assert.equal((await c.send({ image: IMAGE })).error, 'budget');
});

test('nothing is spent if the photo is bad or cannot be counted', async () => {
  const a = setup();
  for (const body of [null, {}, { image: 'hello' }, { image: `/9j/${'A'.repeat(800000)}` }]) assert.ok((await a.send(body)).status >= 400);
  assert.equal(a.calls.length, 0);
  const b = setup({ failPut: true });
  assert.equal((await b.send({ image: IMAGE })).error, 'busy');
  assert.equal(b.calls.length, 0);
});

test('AI service problems become plain errors', async () => {
  const err = (m) => ({ error: { type: 'x', message: m } });
  const cases = [[400, err('You have reached your specified API usage limits.'), 'budget'], [400, err('Your credit balance is too low'), 'budget'], [401, err('invalid x-api-key'), 'key'], [529, err('Overloaded'), 'busy'],
    [200, { ...good, stop_reason: 'refusal' }, 'unclear'], [200, { ...good, content: [{ type: 'text', text: '{"kcal":' }] }, 'unclear']];
  for (const [status, message, error] of cases) assert.equal((await setup({ status, message }).send({ image: IMAGE })).error, error);
});

test('odd answers are held to sensible limits', () => {
  const a = readAnswer({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ ...ANSWER, kcal: 99999, kcal_low: -5, kcal_high: 10, protein_g: 9999 }) }] });
  assert.deepEqual([a.kcal, a.low, a.high, a.protein], [10000, 0, 10000, 500]);
});

test('the backend address must be https', () => {
  assert.equal(cleanUrl(' food.name.workers.dev/ '), 'https://food.name.workers.dev/');
  assert.equal(cleanUrl('http://food.workers.dev'), null);
  assert.equal(cleanUrl('nonsense'), null);
});
