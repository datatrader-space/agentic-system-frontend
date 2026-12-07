// UNIVERSAL_SERVE_IMAGE_PLAN.md (2026-11-30): a virtual try-on model (FASHN VTON v1.5, task virtual-try-on) is tried
// with two photos and the garment's category; an image-to-image model keeps the photo's own size unless another is
// chosen (live 2026-11-30: a 512 photo was stretched to 1024 x 1024 because the Size buttons always sent 1024).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultSize, generateBody, GARMENT_PHOTO_TYPES, isTryOn, mediaKindName, PHOTO_SIZE, sizeChoices, SIZE_PRESETS,
  TRY_ON_CATEGORIES, tryOnBody } from '../src/api/workspace.js';

const vue = readFileSync(new URL('../src/components/WorkspaceModels.vue', import.meta.url), 'utf8');
const testPage = readFileSync(new URL('../src/components/TestPage.vue', import.meta.url), 'utf8');

test('a try-on body carries both photos, the category and the photo type, and a seed when one is given', () => {
  assert.ok(isTryOn('virtual-try-on') && !isTryOn('image-to-image'));
  assert.equal(mediaKindName('virtual-try-on'), 'Virtual try-on');
  assert.deepEqual(TRY_ON_CATEGORIES.map(item => item.id), ['tops', 'bottoms', 'one-pieces']);
  assert.deepEqual(GARMENT_PHOTO_TYPES.map(item => item.id), ['model', 'flat-lay']);
  assert.deepEqual(tryOnBody({ person: 'UA==', garment: 'Rw==', category: 'bottoms', garmentType: 'flat-lay', seed: '9' }),
    { body: { person_image: 'UA==', garment_image: 'Rw==', category: 'bottoms', garment_photo_type: 'flat-lay', seed: 9 } });
  assert.deepEqual(tryOnBody({ person: 'UA==', garment: 'Rw==', category: 'tops' }).body,
    { person_image: 'UA==', garment_image: 'Rw==', category: 'tops', garment_photo_type: 'model' });
});

test('a try-on body without what it needs names the field to fix', () => {
  const base = { person: 'UA==', garment: 'Rw==', category: 'tops' };
  assert.equal(tryOnBody({ ...base, person: '' }).field, 'person_image');
  assert.equal(tryOnBody({ ...base, garment: '' }).field, 'garment_image');
  assert.equal(tryOnBody({ ...base, category: 'hats' }).field, 'category');
  assert.equal(tryOnBody({ ...base, garmentType: 'mannequin' }).field, 'garment_photo_type');
  assert.equal(tryOnBody({ ...base, seed: '-1' }).field, 'seed');
  assert.equal(tryOnBody({ ...base, seed: '2147483648' }).field, 'seed');
});

test("an image-to-image model offers the photo's own size first and then sends no size", () => {
  assert.equal(defaultSize('image-to-image'), 'photo');
  assert.deepEqual(sizeChoices('image-to-image'), [PHOTO_SIZE, ...SIZE_PRESETS.image]);
  assert.deepEqual(generateBody({ prompt: 'make it snow', image: 'QUJD', size: PHOTO_SIZE }, 'image-to-image'),
    { body: { prompt: 'make it snow', image: 'QUJD' } });
  // A size chosen is sent, as before; the text and video models keep their presets and defaults.
  assert.deepEqual(generateBody({ prompt: 'x', image: 'QUJD', size: SIZE_PRESETS.image[1] }, 'image-to-image').body,
    { prompt: 'x', image: 'QUJD', width: 768, height: 1024 });
  assert.equal(defaultSize('text-to-image'), 'square');
  assert.equal(defaultSize('text-to-video'), 'landscape');
  assert.equal(defaultSize('image-to-video'), 'landscape');
  assert.deepEqual(sizeChoices('text-to-image'), SIZE_PRESETS.image);
});

test('the Try panel shows two labelled photo inputs and the category for a try-on, and the words panel otherwise', () => {
  assert.match(vue, /const tryingOn = computed\(\(\) => isTryOn\(mediaTask\.value\)\)/);
  assert.match(vue, /<template v-if="tryingOn">[\s\S]*?class="tryon-photos"/);
  assert.match(vue, /const TRY_ON_WHAT = \{ person: 'The person to dress', garment: 'The garment' \}/);
  assert.match(vue, /<input :id="`gen-\$\{which\}`" type="file" accept="image\/jpeg,image\/png,image\/webp"[^>]*:aria-labelledby="`gen-\$\{which\}-label`"/);
  assert.match(vue, /<label class="field-label" for="gen-category">What the garment is\s*<select id="gen-category" v-model="tryOn\.category"/);
  assert.match(vue, /<legend class="field-label">How the garment is photographed<\/legend>/);
  // The prompt, the photo to start from and the sizes are the words panel's, under its own template.
  assert.match(vue, /<template v-else>\s*<label class="field-label" for="gen-prompt">/);
  assert.match(vue, /tryingOn \? 'Try it on' : 'Generate the image'/);
  assert.match(vue, /:disabled="!usable\|\|generating\|\|!!waking\|\|!genReady"/);
  assert.match(vue, /made = tryOnBody\(\{ \.\.\.photos, category: tryOn\.value\.category, garmentType: tryOn\.value\.garmentType, seed: gen\.value\.seed \}\)/);
  assert.match(vue, /person_image: 'gen-person', garment_image: 'gen-garment', category: 'gen-category'/);
});

test("both Try panels default an image-to-image model to the photo's own size", () => {
  assert.match(vue, /const sizes = computed\(\(\) => sizeChoices\(mediaTask\.value\)\)/);
  assert.match(vue, /watch\(mediaTask, task => \{ gen\.value\.size = defaultSize\(task\); \}, \{ immediate: true \}\)/);
  assert.doesNotMatch(vue, /SIZE_PRESETS\[isVideo/);
  assert.match(testPage, /const sizes = computed\(\(\) => sizeChoices\(loraTask\.value\)\)/);
  assert.doesNotMatch(testPage, /SIZE_PRESETS\[isVideo/);
});

test('an open model idle on a machine keeps its try open, and a try starts it again there first', () => {
  // Owner, 2026-12-01: every model on a machine goes idle after 30 minutes without a call and starts by itself on the
  // next try (the backend's asleep_on: the machine it went idle on).
  assert.match(vue, /const asleep = computed\(\(\) => \(isOpen\.value && state\.value\?\.phase === 'idle' && state\.value\?\.asleep_on\) \|\| null\)/);
  assert.match(vue, /const usable = computed\(\(\) => ready\.value \|\| Boolean\(asleep\.value\)\)/);
  assert.match(vue, /publishedApi\.act\(key, 'start', `machine:\$\{where\.id\}`\)/);
  // Each kind of try waits for it first: the image or try-on, a chat message, a photo; a text, clip, table, series,
  // recording or words through TaskTry's call (taskCall).
  assert.equal((vue.match(/if \(!\(await wakeFirst\(\)\)\) return;/g) || []).length, 3);
  assert.match(vue, /async function taskCall\(input\) \{\s*if \(!\(await wakeFirst\(\)\)\) return null;/);
  assert.match(vue, /data-test="asleep">Idle on \{\{ asleep\.label \}\}/);
  assert.match(vue, /watch\(asleep, now => \{ if \(now\) machine\.value = `machine:\$\{now\.id\}`; \}, \{ immediate: true \}\);/);
  assert.match(vue, /:disabled="!usable\|\|asking\|\|!!waking" aria-label="Choose a photo to try" @change="chooseOpen"/);
});

test('an open audio model is tried with a recording (speech recognition) or words (text to speech or audio)', () => {
  // Owner, 2026-12-01: test an audio transcription and an audio generation open model. The server says the form
  // (hf_form: audio, speech); a recording goes as a file, words as {inputs}, both to published/<key>/call/. Since
  // ADM-1462 the one Try form of every task (TaskTry) takes them, so a project's Test page tries them too.
  assert.match(vue, /<TaskTry v-else-if="state && taskTry" :key="trying\.key" :form="hfForm"/);
  assert.doesNotMatch(vue, /audioTry|askAudio|audioAnswer/);   // no second audio Try beside it
  const taskTry = readFileSync(new URL('../src/components/TaskTry.vue', import.meta.url), 'utf8');
  assert.match(taskTry, /<label v-else-if="form === 'audio'" class="test-input"[^>]*data-test="audio-input"/);
  assert.match(taskTry, /<form v-else-if="form === 'speech'" class="try-form" novalidate data-test="speech-form" @submit\.prevent="sayIt">/);
  assert.match(taskTry, /send\(\{ inputs: t \}, \{ text: t \}\);/);
  assert.match(taskTry, /data-test="made-audio"/);
  assert.match(taskTry, /data-test="heard"/);
  assert.match(vue, /hfForm === 'audio' \? `\$\{trying\.name\} writes down what it hears in your recording\.` : hfForm === 'speech' \? `\$\{trying\.name\} makes audio from your words\.`/);
  assert.match(vue, /hfForm\.value === 'audio' \? 'recording' : hfForm\.value === 'speech' \? 'text' : taskTry\.value \? TASK_UNIT\[hfForm\.value\] \|\| 'photo' : 'photo'/);   // "Each recording goes to..."
  assert.match(vue, /trySteps\(state\.value, openUnit\.value\)/);   // the last step says "Try some text", never "Try a photo"
  const api = readFileSync(new URL('../src/api/workspace.js', import.meta.url), 'utf8');
  assert.match(api, /call: \(key, input\) => \{[\s\S]*?form\.append\('file', input\);[\s\S]*?\/published\/\$\{enc\(key\)\}\/call\/`/);
});
