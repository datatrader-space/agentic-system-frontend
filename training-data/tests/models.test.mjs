import test from 'node:test';
import assert from 'node:assert/strict';
import { U } from './uuid.mjs';
import { anySnippet, callCostText, catalogue, mayEvaluate, measureText, meets, modelsTabs, MODELS_TABS, msText, pythonLiteral, useSnippet, USE_LANGUAGES, SDK_INSTALL } from '../src/api/models.js';

test('a share reads as a percentage and a corner error as a share of the diagonal', () => {
  assert.equal(measureText('wall_recall', 0.9234), '92.3%');
  assert.equal(measureText('median_corner_error', 0.0125), '1.25% of the diagonal');
  assert.equal(measureText('wall_recall', null), '—');
});

test('a measure meets its threshold in its own direction, and says nothing without one', () => {
  const recall = { key: 'wall_recall', direction: 'at_least', threshold: 0.9 };
  const error = { key: 'median_corner_error', direction: 'at_most', threshold: 0.01 };
  assert.equal(meets(recall, 0.95), true);
  assert.equal(meets(recall, 0.85), false);
  assert.equal(meets(error, 0.008), true);
  assert.equal(meets(error, 0.02), false);
  assert.equal(meets(recall, null), null);
  assert.equal(meets({ ...recall, threshold: null }, 0.95), null);
});

test('the catalogue is the backend rows, filtered by words, task and family', () => {
  const rows = [{ name: 'Aadml-Vision-seg-A0', publisher: 'AADML', kind: 'Semantic segmentation', description: 'Every pixel.', family: 'vision' },
                { name: 'SAM 3', publisher: 'Meta AI', kind: 'Instance segmentation', description: 'Masks.', coming: true, family: 'vision' },
                { name: 'Qwen3-8B', publisher: 'Alibaba', kind: 'Chat', description: 'Answers.', coming: true, family: 'llm' }];
  assert.equal(catalogue(rows).length, 3);
  assert.deepEqual(catalogue(rows, 'aadml').map(row => row.name), ['Aadml-Vision-seg-A0']);
  assert.deepEqual(catalogue(rows, '', 'Instance segmentation').map(row => row.name), ['SAM 3']);
  assert.deepEqual(catalogue(rows, '', '', 'llm').map(row => row.name), ['Qwen3-8B']);
  assert.equal(catalogue(rows, '', '', 'vision').length, 2);
});

test('the Use model code calls the SDK in Python and the address otherwise, never with a key', () => {
  const url = 'https://aadml.com/api/training-data/v1/models/segformer-b0/predict';
  assert.deepEqual(USE_LANGUAGES, ['Python SDK', 'JavaScript', 'cURL']);
  const python = useSnippet('Python SDK', url, 'segformer-b0');
  assert.ok(python.includes('from aadml_training import Client') && python.includes('client.run("segformer-b0", "room.jpg")'));
  assert.ok(!python.includes('requests'));
  for (const language of ['JavaScript', 'cURL']) assert.ok(useSnippet(language, url, 'segformer-b0').includes(url), language);
  for (const language of USE_LANGUAGES) assert.ok(useSnippet(language, url, 'segformer-b0').includes('<your app key>'), language);
  assert.equal(SDK_INSTALL, 'pip install aadml-training');
});

test('the Use model dialog says what a call costs, and no amount while no price is set', () => {
  const note = 'Each call the model answers is charged as one photo call, from the balance of the person who made the app.';
  assert.equal(callCostText({ usd_per_call: '0.00120000', cost_note: note }), `$0.0012 a call. ${note}`);
  assert.equal(callCostText({ usd_per_call: null, cost_note: note }), note);
  assert.equal(callCostText(null), '');
});

test('no page still says a paid feature waits for charging (2026-10-29: Dedicated, Use model and Cloud Streaming are open)', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const name of ['WorkspaceModels.vue', 'DedicatedDeployments.vue', 'StreamingTab.vue']) {
    const page = await readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
    assert.ok(!page.includes('not_open'), name);
    assert.ok(!/charging is connected|opens with calls/.test(page), name);
    assert.ok(page.includes('cost_note'), name);
  }
});

test('a duration reads in milliseconds below a second', () => {
  assert.equal(msText(84.4), '84 ms');
  assert.equal(msText(2350), '2.4 s');
  assert.equal(msText(null), '—');
});

test('every tab of the workspace Models page has its own section (2026-10-28: a renamed tab fell through to Usage)', async () => {
  const { readFile } = await import('node:fs/promises');
  const page = await readFile(new URL('../src/components/WorkspaceModels.vue', import.meta.url), 'utf8');
  const names = [...page.match(/const tabs = \[([^\]]*)\]/)[1].matchAll(/name: '([^']+)'/g)].map(m => m[1]);
  assert.ok(names.length >= 3);
  for (const name of names.slice(0, -1)) assert.ok(page.includes(`active==='${name}'`), name);   // the last tab is the v-else
});

// A fake fetch that records every request and answers ``reply`` (JSON) with ``status``; 204 answers nothing.
function fake(reply = {}, status = 200) {
  const asked = [];
  const fetchImpl = async (url, options) => {
    asked.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : undefined, csrf: options.headers['X-CSRFToken'] });
    return { ok: status < 400, status, headers: { get: () => (status === 204 ? '' : 'application/json') }, json: async () => reply };
  };
  return { asked, opts: { fetchImpl, store: null, cookies: 'csrftoken=tok' } };
}

test('the evaluation clients ask the project\'s evaluations, one evaluation, and cancel or retry it', async () => {
  const { evaluationsApi } = await import('../src/api/models.js');
  const { asked, opts } = fake({ evaluations: [], more: false });
  await evaluationsApi.list('walls', { model: 3 }, opts);
  await evaluationsApi.list('walls', { model: 3, before: 51 }, opts);
  await evaluationsApi.list(U(4), {}, opts);
  await evaluationsApi.get('walls', 7, opts);
  await evaluationsApi.cancel('walls', 7, opts);
  await evaluationsApi.retry('walls', 7, opts);
  assert.deepEqual(asked.map(a => `${a.method} ${a.url}`), [
    'GET /api/training-data/app/projects/walls/evaluations/?model=3',
    'GET /api/training-data/app/projects/walls/evaluations/?model=3&before=51',
    `GET /api/training-data/app/projects/${U(4)}/evaluations/`,
    'GET /api/training-data/app/projects/walls/evaluations/7/',
    'POST /api/training-data/app/projects/walls/evaluations/7/cancel/',
    'POST /api/training-data/app/projects/walls/evaluations/7/retry/',
  ]);
  assert.deepEqual(asked.slice(4).map(a => [a.body, a.csrf]), [[{}, 'tok'], [{}, 'tok']]);   // writes carry the CSRF token
});

test('a refused retry (a balance that cannot pay) comes back with the server\'s sentence and code', async () => {
  const { evaluationsApi } = await import('../src/api/models.js');
  const { opts } = fake({ error: 'Your balance cannot pay for this evaluation.', code: 'conflict' }, 409);
  await assert.rejects(evaluationsApi.retry('walls', 7, opts), { status: 409, serverCode: 'conflict', message: 'Your balance cannot pay for this evaluation.' });
});

test('a model block opens its running evaluation, else the one that ended, else the newest measured one', async () => {
  const { newestEvaluation } = await import('../src/api/models.js');
  assert.equal(newestEvaluation({ evaluating: { number: 9 }, ended: null, evaluation: { number: 4 } }), 9);
  assert.equal(newestEvaluation({ evaluating: null, ended: { number: 8 }, evaluation: { number: 4 } }), 8);
  assert.equal(newestEvaluation({ evaluating: null, ended: null, evaluation: { number: 4 } }), 4);
  assert.equal(newestEvaluation({ evaluating: null, ended: null, evaluation: null }), null);
});

test('billable time and what an attempt did read as words', async () => {
  const { billableText, attemptText } = await import('../src/api/models.js');
  assert.equal(billableText(null), '—');
  assert.equal(billableText(undefined), '—');
  assert.equal(billableText(0), '0 s');
  assert.equal(billableText(45), '45 s');
  assert.equal(billableText(60), '1 min');
  assert.equal(billableText(725), '12 min 5 s');
  assert.equal(billableText(7380), '2 h 3 min');
  assert.equal(billableText(3600), '1 h');
  assert.equal(attemptText({ state: 'failed', reason: 'could not be started: no GPU' }), 'could not be started: no GPU');
  assert.equal(attemptText({ state: 'queued', reason: '' }), 'Waiting for a machine');
  assert.equal(attemptText({ state: 'succeeded' }), 'Finished');
});

test('the run and evaluation views offer a log only when the attempt has one, and every paid Cancel asks first', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = name => readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
  // Every attempts list is the one table (ADM-1210 §3.9), whose Log link is shown only with a log.
  const table = await read('AttemptsTable.vue');
  assert.ok(table.includes('<a v-if="a.log"'), 'an attempt\'s Log link is shown only with a log');
  const studio = await read('ProjectStudio.vue');
  assert.ok(studio.includes('<AttemptsTable :attempts="runView.attempts'), 'the run view lists its attempts');
  assert.ok(!studio.includes("@click=\"runAct('cancel')\""), 'the run Cancel opens a confirmation');
  // A language-model or picture and text run's view is one component (ChatRunView), opened by both Train pages.
  for (const name of ['ChatRunView.vue', 'LlmAnalytics.vue']) {
    const page = await read(name);
    assert.ok(!page.includes("@click=\"move('cancel')\""), `${name}: Cancel opens a confirmation`);
    assert.ok(page.includes('<UiDialog') && page.includes('<AttemptsTable :attempts="opened.attempts'), name);
  }
  for (const name of ['LlmTrain.vue', 'TrainKindForm.vue']) assert.ok((await read(name)).includes('<ChatRunView '), name);
  const view = await read('ModelEvaluations.vue');
  assert.ok(view.includes('<AttemptsTable :attempts="detail.attempts"') && view.includes('@click="act(\'cancel\')"') && view.includes('<UiDialog'));
  for (const name of ['ProjectStudio.vue', 'LlmTrain.vue', 'ChatRunView.vue', 'TrainKindForm.vue', 'LlmAnalytics.vue', 'ModelEvaluations.vue', 'RunProvenance.vue', 'AttemptsTable.vue', '../App.vue']) {
    const page = (await read(name)).replace(/\b(confirmCancelRun|confirmCancel|confirmMove)\(/g, '');
    assert.ok(!/(^|[^\w.])(confirm|alert|prompt)\(/m.test(page), `${name}: no native dialog`);
  }
});

// Live, 2026-11-12, SAM 3 on the owner's own machine: the panel said "on AADML's GPU server" and "Its GPU is running. It
// is shared…", and the answer "on its test server". A try on the person's machine names that machine.
test('a try on the person\'s own machine says that machine, never AADML\'s shared GPU', async () => {
  const { readFile } = await import('node:fs/promises');
  const page = await readFile(new URL('../src/components/WorkspaceModels.vue', import.meta.url), 'utf8');
  // The open model's line first (the same panel since 2026-11-30), then the ready-to-use model's: each names the machine.
  for (const opening of ['<p v-if="isOpen&&ready&&state.machine" class="muted">', '<p v-else-if="ready&&state.machine" class="muted">']) {
    const machineReady = page.indexOf(opening);
    assert.ok(machineReady > 0, `the machine's ready line is there: ${opening}`);
    assert.match(page.slice(machineReady, page.indexOf('</p>', machineReady)), /goes to \{\{ state\.machine\.name \}\} and is not kept/);
    assert.doesNotMatch(page.slice(machineReady, page.indexOf('</p>', machineReady)), /photos_tried|AADML's GPU server/);
  }
  // SAM 3 is hosted by AADML since 2026-11-19 (ADM-1182): no shared-GPU words are left on the Try panel.
  assert.doesNotMatch(page, /Its GPU is running/);
  const result = await readFile(new URL('../src/components/PredictionResult.vue', import.meta.url), 'utf8');
  assert.match(result, /answer\.served_by==='machine' \? `on \$\{answer\.served_on \|\| 'your machine'\}`/);
});

test('a read of the Try state that failed once is cleared by the next read that answers', async () => {
  const { readFile } = await import('node:fs/promises');
  const page = await readFile(new URL('../src/components/WorkspaceModels.vue', import.meta.url), 'utf8');
  const load = page.slice(page.indexOf('async function loadState() {'), page.indexOf('function follow()'));
  assert.match(load, /if \(pollFailed\) \{ tryError\.value = ''; pollFailed = false; \}/);
  assert.match(load, /catch \(e\) \{ tryError\.value = e\.message; pollFailed = true; \}/);
});

// ADM-1310 (owner, 2026-11-18): the Train page said only "Nano, Small, Medium, Large". Each size now says its photo side and
// what it is for, the chosen one is explained with Roboflow's published figures, and every size can be compared.
test('the Train page describes the chosen model size and offers a comparison of every size', async () => {
  const { readFile } = await import('node:fs/promises');
  const studio = await readFile(new URL('../src/components/ProjectStudio.vue', import.meta.url), 'utf8');
  assert.ok(studio.includes('const sizeDetails=computed(()=>trainModel.value?.size_details||[]);'), 'sizes come from the server');
  assert.ok(studio.includes('${forcedSide||sizeDetailOf(s).side} px · ${sizeDetailOf(s).best_for}'), 'each option says its side and use');
  // Live, 2026-11-20: the page said "Nano · photos seen at 312 × 312 px" and the run trained at 648, the chosen
  // version's 640 resize. The side said is the one the run is given: the version's (the server's `sides`) when it sets one.
  assert.ok(studio.includes('?.sides?.[trainModel.value?.value]||null'), 'a version that resizes sets the side said');
  assert.ok(studio.includes("photos seen at {{ seenSide.side }} × {{ seenSide.side }} px{{ seenSide.fromVersion ? ' (the size this dataset version resizes them to)' : '' }}"),
    'the chosen size says the side the run sees, and why when the version sets it');
  assert.ok(studio.includes('class="size-about"') && studio.includes('{{ sizeAbout.description }}'), 'the chosen size is explained');
  assert.ok(studio.includes('Measured on everyday objects, not on your photos'), 'the published figures say what they measure');
  assert.ok(studio.includes('<summary>Compare all sizes</summary>'), 'every size can be compared');
  assert.ok(studio.includes('<option>XLarge</option><option>2XLarge</option>'), 'the preview lists every size');
  // Live, 2026-11-19: below the form the panel sat under "GPU it trains on" and read as the GPU's; it follows the size row.
  assert.ok(studio.includes(`max="500"></label><section v-if="live&&page==='train'&&!openChoice&&sizeDetails.length" class="size-about"`), 'the panel sits under the Model size row');
});

test("one call for every model: the SDK run(model, inputs) with the model's own inputs, and the address as it takes them", () => {
  // Owner, 2026-12-01: "give only how to call any model endpoint using sdk the model with argument whatever the model accepts".
  const tryon = { model: 'open-fe7c8eff14ae2c54', example: { person_image: 'person.jpg', garment_image: 'garment.jpg', category: 'tops' },
    how: { address: '/api/training-data/v1/models/open-fe7c8eff14ae2c54/generate', send: 'json', file: null,
      files: ['person_image', 'garment_image'], answer: 'later', poll: '/api/training-data/v1/generations/{id}' } };
  const python = anySnippet('Python SDK', 'https://aadml.com', tryon);
  assert.ok(python.includes('client.run("open-fe7c8eff14ae2c54", {'));
  assert.ok(python.includes('"person_image": "person.jpg",') && python.includes('"category": "tops",'));
  assert.ok(!python.includes('room.jpg') && !python.includes('/predict'));
  const js = anySnippet('JavaScript', 'https://aadml.com', tryon);
  assert.ok(js.includes("fetch('https://aadml.com/api/training-data/v1/models/open-fe7c8eff14ae2c54/generate'"));
  assert.ok(js.includes('await base64(person_image)') && js.includes("result.status !== 'done'"));
  assert.ok(js.includes('bytes.subarray(at, at + 32768)'));                // a large photo never overflows the stack
  const curl = anySnippet('cURL', 'https://aadml.com', tryon);
  assert.ok(curl.includes('"person_image":"<person.jpg as base64>"') && curl.includes('/generations/<generation_id>'));
  const audio = { model: 'open-17af', example: { audio: 'recording.wav' },
    how: { address: '/api/training-data/v1/models/open-17af/call', send: 'bytes', file: 'audio', files: [], answer: 'now' } };
  assert.ok(anySnippet('cURL', 'https://aadml.com', audio).includes('--data-binary "@recording.wav"'));
  const photo = { model: 'sam3', example: { image: 'photo.jpg', classes: ['wall'] },
    how: { address: '/api/training-data/v1/models/sam3/predict', send: 'form', file: 'image', files: [], answer: 'now' } };
  assert.ok(anySnippet('cURL', 'https://aadml.com', photo).includes(`-F 'payload={"classes":["wall"]}'`));
  assert.equal(pythonLiteral({ a: true, b: null, c: [1, false] }), '{\n    "a": True,\n    "b": None,\n    "c": [1, False],\n}');
});

test('ADM-1455: a kind no evaluation job measures has no Compare or Open source models tab, and no Evaluate', () => {
  assert.deepEqual(modelsTabs(null), MODELS_TABS);                                   // before the page loads
  assert.deepEqual(modelsTabs({ evaluated: true }), MODELS_TABS);                    // walls, Find objects: unchanged
  assert.deepEqual(modelsTabs({ evaluated: false }), ['My models', 'Model monitoring']);
  const registered = { state: 'registered', evaluate_refusal: '' };
  assert.equal(mayEvaluate(registered, { evaluated: true }), true);
  assert.equal(mayEvaluate({ state: 'rejected', evaluate_refusal: '' }, { evaluated: true }), false);
  assert.equal(mayEvaluate(registered, { evaluated: false }), false);                // image to image, tabular…
  assert.equal(mayEvaluate({ state: 'registered', evaluate_refusal: 'is a LoRA of a generation model' }, { evaluated: true }), false);
});
