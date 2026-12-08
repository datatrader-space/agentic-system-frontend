// ADM-1448 Phase 5 (frontend): Auto Label with a workflow, Evaluate a workflow, the app grant's scopes and the video /
// stream routes, and a workflow on a connector camera's own machine. The shapes are the backend's
// (workflow_label.sources / estimate, batch_api._batch_row / estimate, workflow_evaluation.report,
// workflow_apps_api.listing, streaming_api on_machine).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  groupSources, familyOfId, idFor, costOf, isWorkflowSource, usdText, workflowEstimateWords,
} from '../src/sourceFamilies.js';
import {
  batchApi, startBody, evaluationChoices, startProblem, batchSummary, estimateText, evaluationView, shareText,
  isEvaluation, photoChoices, NO_LABELLED_VERSION, NO_BATCH_WORKFLOW, EVALUATE,
} from '../src/api/batch.js';
import {
  workflowAppsApi, pageOf, giveProblem, grantOf, scopesOf, scopesText, cleanScopes, routePath, routeExamples, SCOPES,
  KEY_PLACEHOLDER,
} from '../src/api/workflowApps.js';
import { streamingApi, machineCamera, runsOnMachine } from '../src/api/streaming.js';
import { api as annotateApi } from '../src/api/annotate.js';
import { U } from './uuid.mjs';

// A workflow source is named wf<the workflow's UUID> (ADM-1452).
const WF7 = `wf${U(7)}`; const WF9 = `wf${U(9)}`;

// ── fetch stub ─────────────────────────────────────────────────────────────────────────────────────
async function capture(run, answer = '{"ok":true}', status = 200) {
  const calls = []; const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return new Response(answer, { status, headers: { 'content-type': 'application/json' } }); };
  try { await run(); } finally { globalThis.fetch = real; }
  return calls;
}
const sent = call => JSON.parse(call.init.body);

// ── 1. Auto Label with a workflow ──────────────────────────────────────────────────────────────────
const wf = (id, name, version, price) => ({
  id: `wf${id}`, model_id: `wf${id}`, name: `${name} (workflow, version ${version})`, family: 'Workflows', maker: 'Your workflows',
  what: 'The objects of its Outputs step become the shapes of the classes of this project with the same names.',
  detail: `Runs your published workflow; each photo is charged to you at its models' prices, $${price.toFixed(4)} a photo.`,
  unavailable: '', platform: false, hosted: null, workflow: { id, name, version }, price_usd: price, labels: 'polygons', tab: 'workflows',
});
const SOURCES = [
  { id: 'sam3', name: 'SAM 3 (Polygons)', family: 'SAM 3', maker: 'Meta', labels: 'polygons', tab: 'ai' },
  wf(U(7), 'Helmet check', 2, 0.004), wf(U(9), 'Pallet count', 1, 0.0125),
];

test('each published workflow is its own row under "Your workflows", never one "Workflows" row', () => {
  const groups = groupSources(SOURCES);
  const mine = groups.find(g => g.maker === 'Your workflows');
  assert.deepEqual(mine.families.map(f => [f.name, f.ids.polygons]),
    [['Helmet check (workflow, version 2)', WF7], ['Pallet count (workflow, version 1)', WF9]]);
  assert.equal(idFor(familyOfId(groups, WF9), 'polygons'), WF9);
});

test('a workflow source is told apart by its wf<UUID> and workflow, and its detail is its price', () => {
  assert.equal(isWorkflowSource(SOURCES[1]), true);
  assert.equal(isWorkflowSource(SOURCES[0]), false);
  assert.equal(isWorkflowSource({ id: WF7 }), false);              // no workflow object: not guessed
  assert.equal(isWorkflowSource({ id: 'm2', workflow: { id: U(2) } }), false);
  assert.equal(isWorkflowSource({ id: 'wf7', workflow: { id: U(7) } }), false);    // wf<number> is no workflow (ADM-1452)
  assert.match(costOf(SOURCES[1]), /\$0\.0040 a photo/);
  assert.equal(costOf({ id: 'm2', detail: 'As AADML published it' }), '');
});

test('the estimate is said from the server answer, its note as it is', () => {
  const body = { source: WF7, workflow: { id: U(7), name: 'Helmet check', version: 2 }, photos: 3, price_usd: 0.004, estimate_usd: 0.012,
    note: 'At least this: a step that runs more than once on a photo is charged each time it runs.' };
  assert.deepEqual(workflowEstimateWords(body), {
    text: 'Helmet check (version 2) costs at least $0.0040 a photo, so at least $0.0120 for 3 photos, paid from your balance.',
    note: body.note,
  });
  assert.equal(workflowEstimateWords({ ...body, photos: 1, estimate_usd: 0.004 }).text,
    'Helmet check (version 2) costs at least $0.0040 a photo, so at least $0.0040 for 1 photo, paid from your balance.');
  assert.equal(workflowEstimateWords({ ...body, price_usd: 0, estimate_usd: 0 }).text,
    'Helmet check (version 2) costs at least no model charge a photo, paid from your balance.');
  assert.deepEqual(workflowEstimateWords(null), { text: '', note: '' });
  assert.equal(usdText(0), '$0.00'); assert.equal(usdText(1.2), '$1.20'); assert.equal(usdText(0.5), '$0.5000'); assert.equal(usdText('x'), '');
});

test('the estimate is asked with GET detect-estimate, the source and a whole number of photos', async () => {
  const calls = await capture(() => annotateApi.detectEstimate('proj 1', WF7, 3.6));
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/training-data\/app\/projects\/proj%201\/detect-estimate\/\?/);
  assert.ok(calls[0].url.endsWith(`?source=${WF7}&photos=4`), calls[0].url);
  assert.equal(calls[0].init.method || 'GET', 'GET');
});

test('a refused estimate comes back in the server words', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'That model is not offered here any more.', code: 'invalid', field: 'source' }),
    { status: 400, headers: { 'content-type': 'application/json' } });
  try { await assert.rejects(annotateApi.detectEstimate('p', `wf${U(99)}`, 1), { message: 'That model is not offered here any more.' }); }
  finally { globalThis.fetch = real; }
});

// ── 2. Evaluate a workflow ─────────────────────────────────────────────────────────────────────────
const project = {
  ref: 'yard', name: 'Yard', photos: 300, running: false, models: [],
  versions: [
    { name: 'test-v2', title: '', kind_label: 'Test', photos: 80, labelled: 60 },
    { name: 'train_val-v1', title: 'Spring', kind_label: 'Train and validation', photos: 200, labelled: 0 },
  ],
};
const workflows = [{ id: U(7), label: 'Helmet check v2' }];

test('an evaluation measures against the versions with labelled photos only, counted by them', () => {
  assert.deepEqual(evaluationChoices(project).map(c => [c.value, c.photos, c.all]), [['version:test-v2', 60, 80]]);
  assert.deepEqual(evaluationChoices(null), []);
  assert.equal(photoChoices(project)[1].labelled, 60);
});

test('why an evaluation cannot start, in the order a person fixes it', () => {
  const choice = evaluationChoices(project)[0];
  const base = { may: {}, project, purpose: EVALUATE, workflows, workflow: workflows[0], choice };
  assert.equal(startProblem({ ...base, workflows: [] }), NO_BATCH_WORKFLOW);
  assert.equal(startProblem({ ...base, workflow: null }), 'Choose the workflow to evaluate.');
  assert.equal(startProblem({ ...base, project: { ...project, versions: [project.versions[1]] } }), NO_LABELLED_VERSION);
  assert.equal(startProblem({ ...base, choice: { value: 'all', photos: 300 } }), 'Choose the labelled dataset version to measure against.');
  assert.equal(startProblem(base), '');
  assert.match(startProblem({ ...base, choice: { ...choice, photos: 900 } }), /at most 500/);
  // A run (no purpose) is unchanged: a project without a model still asks for a workflow.
  assert.match(startProblem({ may: {}, project, by: 'model', choice }), /no trained model yet/);
});

test('an evaluation is sent with purpose evaluate and its version; a run sends no purpose', () => {
  assert.deepEqual(startBody({ project: 'yard', workflow: U(7), source: 'version', version: 'test-v2', purpose: EVALUATE }),
    { project: 'yard', workflow: U(7), source: 'version', version: 'test-v2', purpose: 'evaluate' });
  assert.deepEqual(startBody({ project: 'yard', workflow: U(7), source: 'all', purpose: 'answer' }), { project: 'yard', workflow: U(7), source: 'all' });
});

test('the estimate is POSTed to workspace/batches/estimate/ with the same body as a start', async () => {
  const calls = await capture(() => batchApi.estimate({ project: 'yard', workflow: U(7), source: 'version', version: 'test-v2', purpose: EVALUATE }));
  assert.match(calls[0].url, /\/training-data\/app\/workspace\/batches\/estimate\/$/);
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(sent(calls[0]), { project: 'yard', workflow: U(7), source: 'version', version: 'test-v2', purpose: 'evaluate' });
  const start = await capture(() => batchApi.start({ project: 'yard', workflow: U(7), source: 'version', version: 'test-v2', purpose: EVALUATE }), '{}', 201);
  assert.equal(sent(start[0]).purpose, 'evaluate');
});

test('the estimate and the evaluation summary are said in words', () => {
  assert.equal(estimateText({ purpose: 'evaluate', photos: 60, price_usd: 0.004, estimate_usd: 0.24, too_many: false, limit: 500, note: 'At least this.' }),
    'At least $0.2400 for 60 photos: $0.0040 a photo, paid from your balance. At least this.');
  assert.match(estimateText({ photos: 900, price_usd: 0.01, estimate_usd: 9, too_many: true, limit: 500 }), /more than the 500 photos a batch takes/);
  assert.equal(estimateText(null), '');
  const said = batchSummary(project, workflows[0], evaluationChoices(project)[0], { byWorkflow: true, purpose: EVALUATE });
  assert.match(said, /^The workflow Helmet check v2 will look at the 60 photos of test-v2 that carry a label\./);
  assert.match(said, /precision, recall and mAP@0\.5/);
});

// As workflow_evaluation.report writes it.
const METRICS = {
  schema: 'aadml.workflow-eval.v1', iou: 0.5, workflow: { id: U(7), version: 2 }, dataset_version: 'test-v2',
  candidate: { test: {
    photos: 57, true_objects: 120, predicted_objects: 110, matched_objects: 99, precision: 0.9, recall: 0.825, map50: 0.8123,
    per_class: { helmet: { true: 80, predicted: 75, matched: 70, precision: 0.9333, recall: 0.875, ap50: 0.86 },
      vest: { true: 40, predicted: 35, matched: 29, precision: 0.8286, recall: 0.725, ap50: 0.7646 } },
    unscored: { car: 3 }, photos_failed: 2, labels_changed: 1, photos_missing: 0,
  } },
  previous: null, comparison: null, undefined: [], not_measured: ['masks: objects are matched by their boxes', 'keypoints'],
};

test('an evaluation report is shown overall and per class, with what was not scored', () => {
  const view = evaluationView(METRICS);
  assert.deepEqual(view.overall.map(f => [f.label, f.value]), [['Precision', '90%'], ['Recall', '82.5%'], ['mAP@0.5', '81.2%']]);
  assert.deepEqual(view.perClass.map(c => [c.name, c.labelled, c.found, c.matched, c.precision, c.recall, c.ap50]),
    [['helmet', 80, 75, 70, '93.3%', '87.5%', '86%'], ['vest', 40, 35, 29, '82.9%', '72.5%', '76.5%']]);
  assert.deepEqual(view.counts, ['57 photos scored', '2 photos failed, not scored', '1 label changed since the version, not scored']);
  assert.equal(view.unscored, 'Not scored, as no label has their class: 3 car.');
  assert.equal(view.objects, '99 of 120 labelled objects found, 110 objects found in all.');
  assert.equal(view.version, 'test-v2');
  assert.deepEqual(view.notMeasured, METRICS.not_measured);
});

test('a measure that could not be made is "Not measured", never 0', () => {
  const view = evaluationView({ candidate: { test: { photos: 0, precision: null, recall: null, map50: null, per_class: {}, unscored: {} } } });
  assert.deepEqual(view.overall.map(f => f.value), ['Not measured', 'Not measured', 'Not measured']);
  assert.equal(shareText(0), '0%');
  assert.equal(evaluationView(null), null);
  assert.equal(evaluationView({ candidate: {} }), null);
  assert.equal(isEvaluation({ purpose: 'evaluate' }), true);
  assert.equal(isEvaluation({ purpose: 'answer' }), false);
});

// ── 3. App keys: scopes, and the video and stream routes ───────────────────────────────────────────
const appsBody = {
  apps: [{ id: U(3), name: 'Yard server', disabled: false }],
  workflows: [{ id: U(12), name: 'Desk check', published_version: 3, path: `/api/training-data/v1/workflows/${U(12)}/infer` }],
  grants: [{ id: U(70), app: { id: U(3), name: 'Yard server' }, workflow: { id: U(12), name: 'Desk check' }, scopes: ['image', 'stream'], may: { revoke: true } }],
  infer: { path: '/api/training-data/v1/workflows/{id}/infer', note: 'Send one image.' },
  video: { path: '/api/training-data/v1/workflows/{id}/videos', note: 'Send one video.', scope: 'video' },
  stream: { path: '/api/training-data/v1/workflows/{id}/streams', note: 'Start a stream.', scope: 'stream' },
  scopes: ['image', 'video', 'stream'],
};

test('the scopes are the server three, in its order, with plain names', () => {
  assert.deepEqual(SCOPES.map(s => [s.key, s.label]), [['image', 'Pictures'], ['video', 'Videos'], ['stream', 'Live streams']]);
  assert.deepEqual(cleanScopes(['stream', 'bogus', 'image']), ['image', 'stream']);
  assert.deepEqual(scopesOf({}), ['image']);                         // a grant from before scopes: pictures alone
  assert.equal(scopesText(scopesOf(appsBody.grants[0])), 'Pictures, Live streams');
});

test('an existing access takes new scopes; the same again, or none, is refused', () => {
  const page = pageOf(appsBody);
  assert.equal(grantOf(page, { app: U(3), workflow: U(12) }).id, U(70));
  assert.equal(giveProblem(page, { app: U(3), workflow: U(12), scopes: ['stream', 'image'] }), 'Yard server may already call Desk check with pictures, live streams.');
  assert.equal(giveProblem(page, { app: U(3), workflow: U(12), scopes: ['image', 'video', 'stream'] }), '');
  assert.equal(giveProblem(page, { app: U(3), workflow: U(12), scopes: [] }), 'Tick what the app may send: pictures, videos or live streams.');
});

test('giving access sends the scopes', async () => {
  const calls = await capture(() => workflowAppsApi.give({ app: U(3), workflow: U(12), scopes: ['video', 'image'] }), '{}', 201);
  assert.deepEqual(sent(calls[0]), { app: U(3), workflow: U(12), scopes: ['image', 'video'] });
});

test('the video and stream routes have copyable examples with the key never filled in', () => {
  const page = pageOf(appsBody);
  assert.equal(page.video.note, 'Send one video.');
  const videoPath = routePath(page.video.path, U(12));
  assert.equal(videoPath, `/api/training-data/v1/workflows/${U(12)}/videos`);
  assert.equal(routePath(page.stream.path, ''), '/api/training-data/v1/workflows/{id}/streams');
  const video = routeExamples('video', 'https://aadml.com/', videoPath);
  assert.deepEqual(video.map(x => x.command), [
    `curl -X POST https://aadml.com/api/training-data/v1/workflows/${U(12)}/videos -H "Authorization: Bearer ${KEY_PLACEHOLDER}" -F file=@video.mp4 -F fps=1`,
    `curl https://aadml.com/api/training-data/v1/workflows/${U(12)}/videos/<job id> -H "Authorization: Bearer ${KEY_PLACEHOLDER}"`,
  ]);
  const stream = routeExamples('stream', 'https://aadml.com', routePath(page.stream.path, U(12)));
  assert.equal(stream.length, 3);
  assert.match(stream[0].command, /-d '\{"source": "<camera id>", "fps": 1, "continuous": false\}'/);
  assert.match(stream[2].command, /streams\/<stream id>\/stop /);
  for (const x of [...video, ...stream]) assert.doesNotMatch(x.command, /aadml_app_[A-Za-z0-9]/);
  assert.deepEqual(routeExamples('image', 'x', '/p'), []);
});

// ── 4. Run on the machine ──────────────────────────────────────────────────────────────────────────
test('a workflow on a connector camera is started with on_machine and nothing else chosen', async () => {
  const calls = await capture(() => streamingApi.start({ project: 'yard', fps: 1, source: U(5), continuous: true, workflow: U(7),
    onMachine: true, skipStill: true, listenConsent: true }), '{}', 201);
  assert.deepEqual(sent(calls[0]), { project: 'yard', fps: 1, source: U(5), workflow: U(7), on_machine: true });
  const plain = await capture(() => streamingApi.start({ project: 'yard', fps: 1, source: U(5), continuous: true, workflow: U(7) }), '{}', 201);
  assert.equal('on_machine' in sent(plain[0]), false);
  // The workflow's Inputs go with it (ADM-1448 Phase 4).
  const valued = await capture(() => streamingApi.start({ project: 'yard', fps: 1, source: U(5), workflow: U(7), onMachine: true, inputs: { min: 2 } }), '{}', 201);
  assert.deepEqual(sent(valued[0]), { project: 'yard', fps: 1, source: U(5), workflow: U(7), on_machine: true, inputs: { min: 2 } });
});

test('the offer is for a connector camera only, and a row says it runs on the machine when the server says so', () => {
  assert.equal(machineCamera({ kind: 'connector' }), true);
  assert.equal(machineCamera({ kind: 'url' }), false);
  assert.equal(machineCamera(null), false);
  assert.equal(runsOnMachine({ on_machine: true }), true);
  assert.equal(runsOnMachine({ machine_job: 41 }), true);
  assert.equal(runsOnMachine({ machine_job: null }), false);
  assert.equal(runsOnMachine({}), false);
});
