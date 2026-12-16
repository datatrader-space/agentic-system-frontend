// ADM-1437: the Train page says the most a run can cost before it starts (training() ``costs``, a picked machine's price
// a second), and every kind that can be labelled can be trained: a Search and similarity, Tabular prediction or
// Time-series forecasting project (training() ``examples``), a Picture and text project (``vision``) and an Image to
// image project (``generation`` with the edit as its only task); the RF-DETR engine is offered only to the kinds it
// trains. Backend contracts: training_models_data/app_api.py training(), runs/, runs/machines/; costs.py,
// example_runs.py, llm/runs.py, diffusion_runs.py.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { U } from './uuid.mjs';
import { kindWords, kindFields, kindForm, kindSettingsBody, kindSettingsWords, kindVersionLabel, kindBaseLine,
  kindMachinesQuery } from '../src/api/kindTraining.js';
import { runtimeCostLine, machineCostLine, startRun, startKeys, chatProgressText, chatRunUnfinished, chatStateTone,
  trainApi } from '../src/api/train.js';
import { llmApi } from '../src/api/llm.js';
import { projectGenTasks, genTaskWords, runKindWords } from '../src/api/anyModel.js';
import { trainsWithEngine } from '../src/allKinds.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const studio = read('../src/components/ProjectStudio.vue');
const kindForm_ = read('../src/components/TrainKindForm.vue');
const anyModel = read('../src/components/TrainAnyModel.vue');
const picker = read('../src/components/MachinePicker.vue');
const llmTrain = read('../src/components/LlmTrain.vue');
const chatRun = read('../src/components/ChatRunView.vue');

async function sentBy(call, answer = { number: 4, version: 'v2' }) {
  const realFetch = globalThis.fetch; let sent;
  globalThis.fetch = async (url, options) => { sent = { url, options }; return new Response(JSON.stringify(answer), { status: 201, headers: { 'content-type': 'application/json' } }); };
  try { await call(); } finally { globalThis.fetch = realFetch; }
  return sent;
}

// ── what a run costs at most ──

const COSTS = { paid: true, start_allowance_seconds: 900, limits: [
  { max_runtime: 1800, at_most: '0.80', charged_at_most: '1.05', instance_type: 'NVIDIA RTX A4000' },
  { max_runtime: 3600, at_most: '1.60', charged_at_most: '2.11', instance_type: 'NVIDIA RTX A4000' },
] };

test('the server’s estimate is what the balance is held for at most, for the limit chosen, on its machine', () => {
  assert.equal(runtimeCostLine(COSTS, 3600),
    'At most $2.11 for this runtime (and up to 15 minutes to start) on NVIDIA RTX A4000; you pay only the seconds it uses.');
  assert.equal(runtimeCostLine(COSTS, '1800'),
    'At most $1.05 for this runtime (and up to 15 minutes to start) on NVIDIA RTX A4000; you pay only the seconds it uses.');
  assert.doesNotMatch(runtimeCostLine(COSTS, 3600), /1\.60/);                 // the provider's cost is never shown
  assert.equal(runtimeCostLine(COSTS, 7200), '');                            // no estimate for that limit: nothing made up
  assert.equal(runtimeCostLine({ ...COSTS, limits: [{ max_runtime: 3600, at_most: '1.60', instance_type: 'x' }] }, 3600), '');
  assert.equal(runtimeCostLine({ paid: false, start_allowance_seconds: 900 }, 3600),
    'This server trains it on its own machine: nothing is charged to your balance.');
  assert.equal(runtimeCostLine({ paid: true, refused: 'The price of a RunPod machine could not be read.' }, 3600),
    'What a run costs could not be read now: The price of a RunPod machine could not be read.');
  assert.equal(runtimeCostLine(null, 3600), '');
});

test('a machine the picker lists: its price a second x (the limit + the start allowance), never a guessed allowance', () => {
  const gpu = { key: 'gpu:a', kind: 'gpu', gpu_name: 'RTX 4090', data_center: 'EU-RO-1', usd_per_hour: '0.72', usd_per_second: '0.000200' };
  assert.equal(machineCostLine(gpu, 3600, 900),
    'At most about $0.90 for this runtime (and up to 15 minutes to start) on RTX 4090 in EU-RO-1; you pay only the seconds it uses.');
  assert.equal(machineCostLine(gpu, 3600, 900, { auto: true }),
    'At most about $0.90 for this runtime (and up to 15 minutes to start) on RTX 4090 in EU-RO-1, the machine Auto would take now; you pay only the seconds it uses.');
  const mine = { key: `machine:${U(7)}`, kind: 'own_machine', label: 'TITAN (3198bb)', usd_per_second: '0.000028' };
  assert.equal(machineCostLine(mine, 1800, 900),
    'At most about $0.08 for this runtime (and up to 15 minutes to start) on your machine TITAN (3198bb); you pay only the seconds it uses.');
  assert.equal(machineCostLine({ ...gpu, usd_per_second: '0.000001' }, 60, 0), 'Less than $0.01 for this runtime on RTX 4090 in EU-RO-1; you pay only the seconds it uses.');
  assert.equal(machineCostLine(gpu, 3600, null), '');                        // the server said no allowance: nothing said
  assert.equal(machineCostLine({ ...gpu, usd_per_second: '' }, 3600, 900), '');
  assert.equal(machineCostLine(null, 3600, 900), '');
  assert.equal(machineCostLine(gpu, 0, 900), '');
});

test('the picker says it for the machine chosen, the one Auto would take or found; every Train form passes the limit', () => {
  assert.match(picker, /maxRuntime: \{ type: Number, default: 0 \}/);
  assert.match(picker, /startAllowance: \{ type: Number, default: null \}/);
  assert.match(picker, /if \(pending\.value\) return machineCostLine\(pending\.value\.machine/);
  assert.match(picker, /props\.aadml \? '' : machineCostLine\(autoFind\(\)/);
  assert.match(picker, /defineExpose\(\{ read, confirm, costText \}\)/);
  assert.match(picker, /<p v-if="costText" class="machine-cost" aria-live="polite">/);
  for (const [name, source, count] of [['studio', studio, 2], ['TrainAnyModel', anyModel, 2], ['TrainKindForm', kindForm_, 1], ['LlmTrain', llmTrain, 1]]) {
    assert.equal((source.match(/:max-runtime="Number\(/g) || []).length, count, name);
  }
  assert.match(studio, /<small v-if="runtimeCost" id="train-runtime-cost" class="field-help">\{\{ runtimeCost \}\}<\/small>/);
  assert.match(studio, /<dt>Most it can cost<\/dt><dd>\{\{ reviewCost \}\}<\/dd>/);
  assert.match(anyModel, /\['Most it can cost', picker\.value\?\.costText \|\| COST_LATER\]/);
  assert.match(anyModel, /\['Most it can cost', genPicker\.value\?\.costText \|\| COST_LATER\]/);
  assert.match(kindForm_, /\['Most it can cost', costNow\(\)\]/);
});

// ── the kinds that train with their own form ──

test('the RF-DETR engine is offered to Find objects, the walls kind and an older project only', () => {
  for (const task of ['segment', 'fmw_walls', '', undefined, 'an-old-task']) assert.equal(trainsWithEngine(task), true, String(task));
  for (const task of ['detect', 'image_generation', 'image_edit', 'vision_qa', 'embeddings', 'tabular', 'forecast',
    'speech_to_text', 'text_classify', 'voice']) assert.equal(trainsWithEngine(task), false, task);
  assert.match(studio, /const engineTask=computed\(\(\)=>trainsWithEngine\(props\.project\?\.task\)\)/);
  assert.match(studio, /<TrainKindForm v-if="live&&page==='train'&&state\.training\?\.can_train&&!state\.training\?\.refused&&kindOffer"/);
  // A kind without the engine still says why no run can start (its role, or the server's refusal).
  assert.match(studio, /<section v-else-if="live&&page==='train'&&!engineTask&&state\.training" class="panel training-config">/);
});

test('each kind is worded, and offers only the settings the server says may be set', () => {
  assert.equal(kindWords('tabular').title, 'Train a tabular prediction model');
  assert.match(kindWords('embeddings').about, /sentence-transformers/);
  assert.match(kindWords('forecast').about, /Chronos-Bolt/);
  assert.equal(kindWords('vision_qa').base, 'Chat model that reads photos');
  assert.equal(kindWords('segment'), null);
  const tabular = kindFields('tabular', ['library', 'rounds', 'learning_rate', 'seed']);
  assert.deepEqual(tabular.map(f => f.name), ['library', 'rounds', 'learning_rate', 'seed']);
  assert.deepEqual(kindFields('tabular', []), []);                                  // the server is the authority
  const vision = kindFields('vision_qa', ['epochs', 'lora', 'max_length']);
  assert.deepEqual(vision.map(f => f.name), ['epochs', 'max_length', 'lora.rank', 'lora.alpha', 'lora.dropout']);
  assert.deepEqual(kindForm(vision), { epochs: '', max_length: '', 'lora.rank': '', 'lora.alpha': '', 'lora.dropout': '' });
});

test('a setting left blank is the trainer’s own; one given is checked against the server’s range', () => {
  const vision = kindFields('vision_qa', ['epochs', 'learning_rate', 'lora']);
  assert.deepEqual(kindSettingsBody({ epochs: '', learning_rate: '' }, vision), { settings: {} });
  assert.deepEqual(kindSettingsBody({ epochs: '3', learning_rate: '0.0002', 'lora.rank': 16, 'lora.dropout': '0.05' }, vision),
    { settings: { epochs: 3, learning_rate: 0.0002, lora: { rank: 16, dropout: 0.05 } } });
  assert.deepEqual(kindSettingsBody({ epochs: '101' }, vision),
    { error: 'Epochs is a whole number from 1 to 100, or blank for the trainer’s own.', field: 'epochs' });
  assert.deepEqual(kindSettingsBody({ epochs: '2.5' }, vision).field, 'epochs');
  const tabular = kindFields('tabular', ['library', 'subsample']);
  assert.deepEqual(kindSettingsBody({ library: 'lightgbm', subsample: '0.8' }, tabular), { settings: { library: 'lightgbm', subsample: 0.8 } });
  assert.deepEqual(kindSettingsBody({ library: 'catboost' }, tabular), { error: 'Library is one of XGBoost or LightGBM.', field: 'library' });
  assert.equal(kindSettingsWords({ library: 'lightgbm', subsample: 0.8 }, tabular), 'Library LightGBM, Share of rows a tree sees 0.8');
  assert.equal(kindSettingsWords({ lora: { rank: 16 } }, vision), 'LoRA rank 16');
  assert.equal(kindSettingsWords({}, vision), 'The trainer’s own for every setting');
});

test('versions, bases and the machines asked for read as the server sends them', () => {
  assert.equal(kindVersionLabel({ name: 'v3', title: 'First pairs', split_counts: { train: 120, val: 30, test: 10 } }),
    'First pairs · v3 · 120 for training, 30 for validation');
  assert.equal(kindVersionLabel({ name: 'v1', split_counts: {} }), 'v1');
  assert.equal(kindBaseLine({ repo: 'acme/minilm', parameters: 22700000, need_gb_train: 4, estimated: true, trainable: true }),
    '23M parameters · about 4 GB of GPU memory to train (estimated)');
  assert.equal(kindBaseLine({ repo: 'acme/vlm', parameters: 2.2e9, trainable: false, why_not: 'acme/vlm is not ready yet (fetching).' }),
    '2.2B parameters. acme/vlm is not ready yet (fetching).');
  assert.deepEqual(kindMachinesQuery({ version: 'v3', model: '', settings: {} }), { version: 'v3' });
  assert.deepEqual(kindMachinesQuery({ version: 'v3', model: 'open-1', settings: { batch_size: 2 } }),
    { version: 'v3', model: 'open-1', settings: '{"batch_size":2}' });
});

test('every form starts a run through the one start: its key, and where it trains only when one was chosen', async () => {
  const keys = startKeys(() => 'k1');
  const body = { version: 'v3', settings: { rounds: 50 }, max_runtime: 1800 };
  const sent = await sentBy(() => startRun(U(9), body, keys, ''));
  assert.equal(sent.url, `/api/training-data/app/projects/${U(9)}/runs/`);
  assert.deepEqual(JSON.parse(sent.options.body), { ...body, key: 'k1' });             // AADML's own machine: no compute
  const there = await sentBy(() => startRun(U(9), { ...body, model: 'open-1' }, startKeys(() => 'k2'), `machine:${U(7)}`));
  assert.deepEqual(JSON.parse(there.options.body), { ...body, model: 'open-1', key: 'k2', compute: `machine:${U(7)}` });
  const asked = await sentBy(() => trainApi.machines(U(9), kindMachinesQuery({ version: 'v3', model: 'open-1', settings: { max_length: 1024 } })));
  assert.equal(asked.url, `/api/training-data/app/projects/${U(9)}/runs/machines/?version=v3&model=open-1&settings=%7B%22max_length%22%3A1024%7D`);
  // The form: a tabular run goes on AADML's CPU unless the person's machine is chosen; a picture and text run is listed
  // as the language-model run it is, not opened as a photo run.
  assert.match(kindForm_, /:aadml="cpuOnly \? AADML_CPU : null"/);
  assert.match(kindForm_, /startRun\(props\.projectRef, made, keys, compute\.value\)/);
  assert.match(kindForm_, /if \(vision\.value\) \{[\s\S]*emit\('changed'\);[\s\S]*\} else \{[\s\S]*emit\('started', run\.number\);/);
  assert.match(kindForm_, /picker\.value\.confirm\(start\)/);                          // the machine is approved first
  assert.match(kindForm_, /role="alert"/);
  assert.doesNotMatch(kindForm_, /window\.(alert|confirm|prompt)\(/);
});

test('a picture and text run’s progress reads as a language-model run’s', () => {
  assert.equal(chatProgressText(null), '—');
  assert.equal(chatProgressText({ phase: 'training', steps: 40, steps_done: 12 }), '12 of 40 steps');
  assert.equal(chatProgressText({ phase: 'exporting', steps: 40, steps_done: 40 }), 'exporting: 40 of 40 steps');
  assert.equal(chatProgressText({ phase: 'preparing' }), 'loading the model and the data');
  assert.equal(chatProgressText({ phase: 'starting' }), 'Starting the training on your machine');
});

test('a language-model Train page reviews the run with the most it can cost before it starts', () => {
  assert.match(llmTrain, /const allowance = computed\(\(\) => page\.value\?\.costs\?\.start_allowance_seconds \?\? null\);/);
  assert.match(llmTrain, /<small v-if="ownCost" id="llm-runtime-cost" class="field-help">\{\{ ownCost \}\}<\/small>/);
  assert.match(llmTrain, /\['Most it can cost', picker\.value\?\.costText \|\| ownCost\.value \|\| 'Said with the machine it trains on, before anything starts'\]/);
  assert.match(llmTrain, /@click="review"><Play :size="15" \/> \{\{ busy \? 'Starting…' : 'Review training' \}\}/);
  assert.match(llmTrain, /function startNow\(\) \{ reviewing\.value = false; if \(picker\.value\) picker\.value\.confirm\(start\); else start\(\); \}/);
});

test('a picture and text run opens and cancels like a language-model run, in the one run view', async () => {
  assert.equal(chatRunUnfinished({ state: 'running' }), true);
  assert.equal(chatRunUnfinished({ state: 'cancelled' }), false);
  assert.deepEqual(['succeeded', 'queued', 'failed'].map(chatStateTone), ['green', 'purple', 'neutral']);
  assert.match(kindForm_, /<UiButton :aria-label="`View run \$\{r\.number\}`" @click="opened = r\.number">View run<\/UiButton>/);
  assert.match(kindForm_, /<ChatRunView :project-ref="projectRef" :number="opened" :can-train="!!training\.can_train"/);
  assert.match(llmTrain, /<ChatRunView v-else :project-ref="project\.ref" :number="opened"/);
  assert.match(chatRun, /@click="cancelling = true"><X :size="15" \/> Cancel<\/UiButton>/);           // asked first
  assert.match(chatRun, /run\?\.task === 'vision_qa' \? 'Picture and text'/);
  const opened = await sentBy(() => llmApi.trainingRun(U(5), 2), {});
  assert.equal(opened.url, `/api/training-data/app/projects/${U(5)}/llm/training/runs/2/`);
  const cancelled = await sentBy(() => llmApi.trainingMove(U(5), 2, 'cancel'), {});
  assert.equal(cancelled.url, `/api/training-data/app/projects/${U(5)}/llm/training/runs/2/cancel/`);
  assert.equal(cancelled.options.method, 'POST');
});

// ── Image to image ──

test('an Image to image project learns the edit only: a base without it is listed with the reason, never offered', () => {
  const sdxl = { value: 'sdxl', tasks: ['text-to-image', 'image-edit'] };
  const flux = { value: 'flux', tasks: ['text-to-image'] };
  assert.deepEqual(projectGenTasks(sdxl, ['image-edit']), ['image-edit']);
  assert.deepEqual(projectGenTasks(flux, ['image-edit']), []);
  assert.deepEqual(projectGenTasks(sdxl, ['text-to-image', 'text-to-video', 'image-to-video']), ['text-to-image']);
  assert.deepEqual(projectGenTasks(flux, undefined), ['text-to-image']);              // an older server: the base's own
  assert.equal(genTaskWords('image-edit'), 'Image to image: edits learnt from pairs');
  assert.match(anyModel, /`It does not learn what this project trains \(\$\{\(gen\.value\?\.tasks \|\| \[\]\)\.map\(genTaskWords\)\.join\(', '\)\}\)\.`/);
  assert.match(anyModel, /\{\{ edit \? 'Version of pairs' : 'Caption version' \}\}/);
  assert.match(anyModel, /<template v-if="!edit"><label class="field-label wide" :for="`gen-trigger_words-\$\{uid\}`">/);
});

test('a search, tabular or forecasting run says its kind in the Runs list', () => {
  assert.equal(runKindWords({ kind: 'embed' }), 'Search and similarity model');
  assert.equal(runKindWords({ kind: 'tabular' }), 'Tabular model');
  assert.equal(runKindWords({ kind: 'forecast' }), 'Forecasting model');
  assert.equal(runKindWords({ kind: 'segment' }), '');
});

// ADM-1540: a detect, segment, keypoints or classify project also trains a YOLO model, sealed on the person's own
// machines only (training() ``yolo``, yolo_runs.py); every licence trains.
test('a YOLO run is worded, offers YOLO’s settings, asks for own machines and starts with yolo', () => {
  assert.equal(kindWords('yolo').title, 'Train a YOLO model');
  assert.match(kindWords('yolo').about, /own machines, sealed/);
  assert.match(kindWords('yolo').about, /Every licence trains/);
  const yolo = kindFields('yolo', ['epochs', 'imgsz', 'optimizer', 'amp']);
  assert.deepEqual(yolo.map(f => f.name), ['epochs', 'imgsz', 'optimizer', 'amp']);
  assert.deepEqual(kindSettingsBody({ epochs: '20', imgsz: '640', optimizer: 'AdamW', amp: 'off' }, yolo),
    { settings: { epochs: 20, imgsz: 640, optimizer: 'AdamW', amp: 'off' } });
  assert.equal(kindSettingsBody({ imgsz: '8' }, yolo).field, 'imgsz');                 // the server's range, checked here too
  assert.equal(kindSettingsBody({ optimizer: 'Lion' }, yolo).field, 'optimizer');
  assert.deepEqual(kindMachinesQuery({ version: 'v1', model: 'yolo:yolo11n.pt', settings: {}, yolo: true }),
    { version: 'v1', model: 'yolo:yolo11n.pt', yolo: '1' });
  assert.deepEqual(kindMachinesQuery({ version: 'v1', model: 'm', yolo: false }), { version: 'v1', model: 'm' });
  assert.match(kindForm_, /made = \{ \.\.\.\(yolo\.value \? \{ yolo: true \} : \{\}\)/);
  assert.match(kindForm_, /:rented-refused="yolo \? OWN_ONLY/);                       // never a rented GPU or AADML's
  assert.match(studio, /<TrainKindForm v-if="[^"]*state\.training\?\.yolo" kind="yolo"/);
  // the Training refusal stays the other forms' else: the YOLO form comes after it, never between them
  assert.match(studio, /<TrainAnyModel v-else-if=[^>]*\/><section v-else-if="live&&page==='train'&&!engineTask&&state\.training"[\s\S]*?<\/section><TrainKindForm v-if="[^"]*" kind="yolo"/);
  const result = read('../src/components/PipelineResult.vue');                     // a YOLO answer's outline and points
  assert.match(result, /<polygon v-if="b\.outline"/);
  assert.match(result, /<circle v-for="\(p, j\) in b\.points"/);
  assert.match(result, /!\(p\[2\] < 0\.25\)/);
});
