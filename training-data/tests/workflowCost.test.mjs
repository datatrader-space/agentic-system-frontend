// ADM-1448 Phase 3: what one frame of the chosen workflow costs, shown when a stream is started (backend
// streaming_api.workspace_stream_workflow_cost, frames.frame_cost).
import test from 'node:test';
import assert from 'node:assert/strict';
import { U } from './uuid.mjs';
import { readFileSync } from 'node:fs';
import { streamingApi, frameCostView, workflowCostReader } from '../src/api/streaming.js';

const COMPLETE = {
  workflow: { id: U(4), name: 'Bottle line', version: 3 }, fps: 2, floor_usd: '0.00145000', complete: true,
  steps: [
    { node_id: 'find', step: 'Find bottles', type: 'vision.model', charged: 'per_image', usd: '0.00100000' },
    { node_id: 'code', step: 'Fill level', type: 'action.frame_code', charged: 'per_second', usd: '0.00045000', usd_per_second: '0.00090000' },
  ],
};

test('the cost is read for the workflow at the chosen fps, in the active workspace', async () => {
  let seen;
  const realFetch = globalThis.fetch;
  const realStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => ({ activeWorkspaceId: U(7) })[key] ?? null } });
  globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify(COMPLETE), { status: 200, headers: { 'content-type': 'application/json' } }); };
  try {
    assert.deepEqual(await streamingApi.workflowCost(U(4), 2), COMPLETE);
  } finally {
    globalThis.fetch = realFetch;
    if (realStorage) Object.defineProperty(globalThis, 'localStorage', realStorage); else delete globalThis.localStorage;
  }
  assert.equal(seen.url, `/api/training-data/app/workspace/stream-workflows/${U(4)}/cost/?fps=2`);
  assert.equal(seen.init.method, 'GET');
  assert.equal(seen.init.headers['X-Workspace-ID'], U(7));
});

test('a complete cost: at least the floor a frame and an hour, each step and how it is paid', () => {
  const view = frameCostView(COMPLETE);
  assert.equal(view.headline, 'At least $0.00145 a frame, $10.44 an hour at 2 frames a second.');
  assert.deepEqual(view.lines, [
    { key: 'find', step: 'Find bottles', paid: '$0.001 a frame' },
    { key: 'code', step: 'Fill level', paid: '$0.00045 a frame (sandbox time, $0.0009 a second)' },
  ]);
  assert.equal(view.left, '');
});

test('an incomplete cost says plainly which steps are paid by the token or by sandbox seconds and are not in it', () => {
  const view = frameCostView({
    fps: 1, floor_usd: '0.001', complete: false,
    steps: [
      { node_id: 'find', step: 'Find people', charged: 'per_image', usd: '0.001' },
      { node_id: 'ask', step: 'Is the door open', charged: 'per_token', usd: null },
      { node_id: 'code', step: 'Count', charged: 'per_second', usd: null, usd_per_second: '0.0009' },
      { node_id: 'n', step: 'Draw', charged: 'none', usd: null },
    ],
  });
  assert.equal(view.headline, 'At least $0.001 a frame, $3.60 an hour at 1 frame a second.');
  assert.deepEqual(view.lines.map(l => l.paid), ['$0.001 a frame', 'by the tokens its vision model reads and writes', "by its sandbox's running seconds, $0.0009 a second"]);
  assert.equal(view.left, '"Is the door open" is paid by the token (a vision model), and "Count" is paid by sandbox seconds, so they are not in this figure.');
  const one = frameCostView({ fps: 1, floor_usd: '0', complete: false, steps: [{ node_id: 'a', step: 'Ask', charged: 'per_token', usd: null }] });
  assert.equal(one.left, '"Ask" is paid by the token (a vision model), so it is not in this figure.');
  const two = frameCostView({ fps: 1, floor_usd: '0', complete: false, steps: [{ node_id: 'a', step: 'Ask', charged: 'per_token' }, { node_id: 'b', step: 'Read', charged: 'per_token' }] });
  assert.equal(two.left, '"Ask" and "Read" are paid by the token (a vision model), so they are not in this figure.');
  assert.equal(frameCostView(null), null);
});

test('the cost is read again when the fps or the workflow changes, and an older answer is dropped', async () => {
  const states = [];
  const asked = [];
  const answers = {};
  const reader = workflowCostReader(s => states.push(s), (id, fps) => {
    asked.push([id, fps]);
    return new Promise(resolve => { answers[`${id}@${fps}`] = resolve; });
  });
  const first = reader.read(U(4), 1);
  const second = reader.read(U(4), 2);                 // the person picked 2 frames a second before the first answer
  answers[`${U(4)}@2`]({ ...COMPLETE, fps: 2 });
  await second;
  answers[`${U(4)}@1`]({ ...COMPLETE, fps: 1 });            // late, for the old fps: dropped
  await first;
  assert.deepEqual(asked, [[U(4), 1], [U(4), 2]]);
  assert.equal(states.at(-1).view.headline, 'At least $0.00145 a frame, $10.44 an hour at 2 frames a second.');
  assert.equal(states.filter(s => s.view).length, 1);
  reader.clear();
  assert.deepEqual(states.at(-1), { loading: false, view: null, error: '' });
});

test('a refusal is shown in the server\'s own words', async () => {
  const states = [];
  const refused = Object.assign(new Error('Not found.'), { status: 404 });
  const reader = workflowCostReader(s => states.push(s), async () => { throw refused; });
  await reader.read('99', 1);
  assert.deepEqual(states.at(-1), { loading: false, view: null, error: 'Not found.' });
  const draft = workflowCostReader(s => states.push(s), async () => { throw new Error('The workflow has no published version.'); });
  await draft.read('5', 1);
  assert.equal(states.at(-1).error, 'The workflow has no published version.');
});

test('the start dialog reads the cost for the chosen workflow and fps and shows the view, the gap and a refusal', () => {
  const vue = readFileSync(new URL('../src/components/StreamingTab.vue', import.meta.url), 'utf8');
  assert.match(vue, /creating\.value, String\(form\.value\.workflow \|\| ''\), Number\(form\.value\.fps\)/);
  for (const shown of ['workflowCost.view.headline', 'workflowCost.view.left', 'workflowCost.error', 'l.step', 'l.paid']) assert.ok(vue.includes(shown), shown);
});
