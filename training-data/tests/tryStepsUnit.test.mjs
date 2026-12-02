import test from 'node:test';
import assert from 'node:assert/strict';
import { trySteps, TRY_LAST_STEP } from '../src/api/workspace.js';

const ready = { phase: 'ready', published: { state: 'ready' } };

test('the last Try step names what one call takes, never "a photo" for a text-to-speech model', () => {
  const last = unit => trySteps(ready, unit).at(-1);
  assert.equal(last('text').label, 'Try some text');
  assert.doesNotMatch(last('text').hint, /photo/i);
  assert.equal(last('recording').label, 'Try a recording');
  assert.equal(last('clip').label, 'Try a clip');
  assert.equal(last('table row').label, 'Try some rows');
  assert.equal(last('series').label, 'Try a series');
  assert.equal(last('text').state, 'done');
});

test('a photo model, or a unit not listed, keeps the photo step; the first two steps never change', () => {
  assert.equal(trySteps(ready).at(-1).label, 'Try a photo');
  assert.equal(trySteps(ready, 'something-new').at(-1).label, 'Try a photo');
  assert.deepEqual(trySteps(ready, 'text').slice(0, 2).map(s => s.label), ['Make it ready', 'Start its test server']);
  for (const [unit, [label, hint]] of Object.entries(TRY_LAST_STEP)) assert.ok(label && hint, unit);
});
