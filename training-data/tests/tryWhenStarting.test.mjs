// A try of a model that is starting (owner, 2026-12-03: "when a model is on idle state we show progress the model is
// starting instead of showing error"): whenStarted sends the try, says how far the start is on each 503 ``starting``,
// reads the model's state until it runs, then sends the try again. followGeneration hands on the start's words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { followGeneration, startingLine, whenStarted } from '../src/api/workspace.js';

const starting = message => Object.assign(new Error(message), { status: 503, serverCode: 'starting' });
const clock = () => { let t = 0; return { now: () => t, wait: async ms => { t += ms; } }; };

test('the waiting line is the start in the server words, without try again, with the seconds so far', () => {
  assert.equal(startingLine('Starting SAM 3 on TITAN (3198bb): downloading 45%. It answers in a minute or two; nothing was charged.', 12),
    'Starting SAM 3 on TITAN (3198bb): downloading 45%… 12 s');
  assert.equal(startingLine('Qwen was idle and is starting again on TITAN (3198bb); try again in a minute or two. Nothing was charged.'),
    'Qwen was idle and is starting again on TITAN (3198bb)…');
  assert.equal(startingLine('Starting SAM 3 on TITAN (3198bb)', 0), 'Starting SAM 3 on TITAN (3198bb)…');
  assert.equal(startingLine(''), 'Starting the model…');
});

test('an idle model is started by the try, its start said, and the try sent again once it runs', async () => {
  const { now, wait } = clock();
  let sent = 0; const said = [];
  const states = [{ phase: 'starting', starting: 'Starting SAM 3 on TITAN (3198bb): downloading 45%' },
    { phase: 'starting', starting: 'Starting SAM 3 on TITAN (3198bb): loading the model' }, { phase: 'ready' }];
  const answer = await whenStarted(async () => {
    sent += 1;
    if (sent === 1) throw starting('Starting SAM 3 on TITAN (3198bb). It answers in a minute or two; nothing was charged.');
    return { walls: [] };
  }, { onStarting: words => said.push(words), readState: async () => states.shift(), now, wait });
  assert.deepEqual(answer, { walls: [] });
  assert.equal(sent, 2);
  assert.deepEqual(said, ['Starting SAM 3 on TITAN (3198bb)…',
    'Starting SAM 3 on TITAN (3198bb): downloading 45%… 3 s', 'Starting SAM 3 on TITAN (3198bb): loading the model… 6 s']);
});

test('any other refusal is thrown at once, never retried', async () => {
  let sent = 0;
  const refused = Object.assign(new Error('Not running now: AADML starts it.'), { status: 409, serverCode: 'unavailable' });
  await assert.rejects(whenStarted(async () => { sent += 1; throw refused; }, clock()), refused);
  assert.equal(sent, 1);
});

test('a start that failed is said with the state reason', async () => {
  await assert.rejects(
    whenStarted(async () => { throw starting('Starting SAM 3.'); },
      { ...clock(), readState: async () => ({ phase: 'failed', refused: 'SAM 3 is not running now: out of memory.' }) }),
    /out of memory/);
});

test('a start that takes too long, or a try the person left, ends with the last refusal', async () => {
  const { now, wait } = clock();
  await assert.rejects(whenStarted(async () => { throw starting('Starting SAM 3.'); },
    { now, wait, mostMs: 10000, readState: async () => ({ phase: 'starting', starting: 'Starting SAM 3' }) }), /Starting SAM 3/);
  let wanted = true; let reads = 0;
  await assert.rejects(whenStarted(async () => { throw starting('Starting SAM 3.'); },
    { ...clock(), stillWanted: () => wanted, readState: async () => { reads += 1; wanted = false; return { phase: 'starting' }; } }),
  /Starting SAM 3/);
  assert.equal(reads, 1);
});

test('a generation says how far its model start is while the worker waits for it', async () => {
  const seen = [];
  const replies = [{ status: 'running', said: 'Starting FLUX on TITAN (3198bb): downloading 45%. It answers in a minute or two; nothing was charged.' },
    { status: 'running' }, { status: 'done', images: [{ url: 'u' }] }];
  const done = await followGeneration({ generation_id: 'g', status: 'queued' },
    { onState: (status, said) => seen.push([status, said]), wait: async () => {}, ask: async () => replies.shift() });
  assert.deepEqual(done.images, [{ url: 'u' }]);
  assert.deepEqual(seen, [['queued', ''], ['running', 'Starting FLUX on TITAN (3198bb): downloading 45%. It answers in a minute or two; nothing was charged.'], ['running', '']]);
});

test('with no state to read (Auto Label), the call is sent again after each wait until the model answers', async () => {
  const { now, wait } = clock();
  let sent = 0; const said = [];
  const answer = await whenStarted(async () => {
    sent += 1;
    if (sent < 3) throw starting('Starting SAM 3 on RTX 3070 (6a1e70): loading the model. It answers in a minute or two; nothing was charged.');
    return { shapes: [] };
  }, { onStarting: words => said.push(words), now, wait });
  assert.deepEqual(answer, { shapes: [] });
  assert.equal(sent, 3);
  assert.deepEqual(said, ['Starting SAM 3 on RTX 3070 (6a1e70): loading the model…', 'Starting SAM 3 on RTX 3070 (6a1e70): loading the model… 3 s']);
});
