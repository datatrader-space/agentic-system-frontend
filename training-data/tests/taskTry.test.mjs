import test from 'node:test';
import assert from 'node:assert/strict';
import { takesTaskTry, heardOf, madeAudioOf, tableRows, tableAnswers, seriesBody, forecastChart, scoredLabels, entitySpans, keypointAnswer, boxFrom, depthAnswer, depthColour, depthValue } from '../src/api/taskTry.js';
import { generateBody } from '../src/api/workspace.js';
import { anySnippet } from '../src/api/models.js';

test('the Try forms of the new tasks, by the hf_form the server gives', () => {
  // ADM-1462: a recording (audio) and words a voice says (speech) are tried here too, on the Test page and on Models.
  assert.deepEqual(['text', 'video', 'table', 'series', 'audio', 'speech', 'tensor', 'photo'].map(f => takesTaskTry(f, '')), [true, true, true, true, true, true, true, false]);
  assert.equal(takesTaskTry('photo-prompted', 'keypoint-detection'), true);
  assert.equal(takesTaskTry('photo-prompted', 'zero-shot-object-detection'), false);
});

test('table rows from a pasted CSV: numbers as numbers, an empty cell as missing; or rows as JSON', () => {
  assert.deepEqual(tableRows('size,rooms,city\n120,3,Lahore\n80,,"Karachi, Sindh"').rows,
    [{ size: 120, rooms: 3, city: 'Lahore' }, { size: 80, rooms: null, city: 'Karachi, Sindh' }]);
  assert.deepEqual(tableRows('[{"a": 1}]').rows, [{ a: 1 }]);
  assert.match(tableRows('a,b\n1').error, /Line 2 has 1 values/);
  assert.match(tableRows('a,a\n1,2').error, /each once/);
  assert.match(tableRows('a,b').error, /at least one row/);
  assert.match(tableRows('').error, /Paste a CSV/);
  assert.deepEqual(tableAnswers([{ label: 'left', scores: { stayed: 0.2, left: 0.8 } }, { value: 12.5 }, 'x']),
    [{ label: 'left', scores: [['left', 0.8], ['stayed', 0.2]] }, { value: 12.5 }, { other: true }]);
});

test('a series to forecast: values in time order, steps ahead and quantiles checked before the call', () => {
  assert.deepEqual(seriesBody({ itemId: 'shop-1', values: '1, 2 3;4', horizon: '3', quantiles: '0.1 0.9' }).body,
    { series: [{ item_id: 'shop-1', values: [1, 2, 3, 4] }], horizon: 3, quantiles: [0.1, 0.9] });
  assert.deepEqual(seriesBody({ values: '5,6' }).body, { series: [{ item_id: 'series-1', values: [5, 6] }] });
  assert.equal(seriesBody({ values: '5' }).field, 'values');
  assert.match(seriesBody({ values: '5,x' }).error, /is not a number/);
  assert.equal(seriesBody({ values: '1,2', horizon: '0' }).field, 'horizon');
  assert.equal(seriesBody({ values: '1,2', quantiles: '1.5' }).field, 'quantiles');
  const chart = forecastChart([1, 2], { mean: [3, 4], quantiles: { 0.9: [5, 6], 0.1: [1, 2], bad: [1] } });
  assert.deepEqual([chart.steps, chart.min, chart.max, chart.band.low[0], chart.band.high[0]], [4, 1, 6, 0.1, 0.9]);
});

test('scores, entities and keypoints are read from the answer, each field checked', () => {
  assert.deepEqual(scoredLabels([{ label: 'fall', score: 0.2 }, { label: 'walk', score: 0.7 }, { label: 'x' }]).map(s => s.label), ['walk', 'fall']);
  const text = 'Sara lives in Lahore';
  assert.deepEqual(entitySpans(text, [{ entity_group: 'PER', score: 0.99, start: 0, end: 4 }, { entity: 'B-LOC', start: 14, end: 20 },
    { entity_group: 'X', start: 2, end: 6 }, { start: 30, end: 40 }]),
  [{ start: 0, end: 4, label: 'PER', score: 0.99 }, { start: 14, end: 20, label: 'LOC', score: null }]);
  const k = keypointAnswer({ objects: [{ box: [1, 2, 30, 40], label: 'person', score: 0.9, keypoints: [{ name: 'nose', x: 5, y: 6, score: 0.8 }, { name: 'bad' }] }, { box: [1] }], skeleton: [[0, 1], [1]] });
  assert.equal(k.objects.length, 1);
  assert.deepEqual(k.objects[0].points, [{ name: 'nose', x: 5, y: 6, score: 0.8 }]);
  assert.deepEqual(k.skeleton, [[0, 1]]);
  assert.deepEqual(boxFrom([30.4, 40], [10, 5.6]), [10, 6, 30, 40]);
});

test('a depth answer is a PNG with its range; its colours run from the lowest value to the highest', () => {
  assert.equal(depthAnswer({ depth: 'not base64!' }), null);
  const d = depthAnswer({ depth: 'iVBORw0KGgo=', min: 0.5, max: 4.5, width: 4, height: 3 });
  assert.deepEqual([d.png.slice(0, 22), d.min, d.max, d.width], ['data:image/png;base64,', 0.5, 4.5, 4]);
  assert.deepEqual(depthColour(0), [253, 231, 37]);
  assert.deepEqual(depthColour(1), [68, 1, 84]);
  assert.deepEqual(depthColour(-3), [253, 231, 37]);
  assert.equal(depthValue(255, d), 4.5);
  assert.equal(depthValue(0, d), 0.5);
});

test('an image edit sends how closely it keeps to the photo only when given, 1 to 10', () => {
  const base = { prompt: 'Paint it blue', image: 'b64' };
  assert.equal(generateBody(base, 'image-to-image').body.image_guidance, undefined);
  assert.equal(generateBody({ ...base, guidance: '1.5' }, 'image-to-image').body.image_guidance, 1.5);
  assert.equal(generateBody({ ...base, guidance: '11' }, 'image-to-image').field, 'image_guidance');
  assert.equal(generateBody({ prompt: 'A cat', guidance: '5' }, 'text-to-image').body.image_guidance, undefined);
});

test('the Use dialog of every new served task: a clip as bytes, rows and a series as JSON, a photo for keypoints as base64', () => {
  const at = 'https://aadml.com'; const address = key => `/api/training-data/v1/models/${key}/call`;
  // video-classification (platform_api.how_called: the clip itself as the body)
  const video = { model: 'open-v1', example: { video: 'clip.mp4', top_k: 5 }, how: { address: address('open-v1'), send: 'bytes', file: 'video', files: [], answer: 'now' } };
  const curl = anySnippet('cURL', at, video);
  assert.ok(curl.includes('-H "Content-Type: video/mp4"') && curl.includes('--data-binary "@clip.mp4"'));
  assert.ok(!curl.includes('audio/wav'));
  const js = anySnippet('JavaScript', at, video);
  assert.ok(js.includes("'Content-Type': clip.type") && js.includes('body: clip,'));
  assert.ok(anySnippet('Python SDK', at, video).includes('"video": "clip.mp4",'));
  // a recording keeps its own words
  const audio = { model: 'open-a1', example: { audio: 'recording.wav' }, how: { address: address('open-a1'), send: 'bytes', file: 'audio', files: [], answer: 'now' } };
  assert.ok(anySnippet('JavaScript', at, audio).includes('body: recording,'));
  assert.ok(anySnippet('cURL', at, audio).includes('-H "Content-Type: audio/wav"'));
  // tabular and time-series forecasting: JSON as the model takes it
  const table = { model: 'open-t1', example: { rows: [{ size: 120, rooms: 3 }] }, how: { address: address('open-t1'), send: 'json', file: null, files: [], answer: 'now' } };
  assert.ok(anySnippet('cURL', at, table).includes('"rows":[{"size":120,"rooms":3}]'));
  const series = { model: 'open-s1', example: { series: [{ item_id: 'shop-1', values: [1, 2] }], horizon: 12, quantiles: [0.1, 0.5, 0.9] },
    how: { address: address('open-s1'), send: 'json', file: null, files: [], answer: 'now' } };
  const py = anySnippet('Python SDK', at, series);
  assert.ok(py.includes('"horizon": 12,') && py.includes('"quantiles": [0.1, 0.5, 0.9],'));
  // keypoint-detection (photo-prompted): the photo as base64 inside the JSON, boxes optional
  const keypoints = { model: 'open-k1', example: { image: 'image.jpg', threshold: 0.5 }, how: { address: address('open-k1'), send: 'json', file: null, files: ['image'], answer: 'now' } };
  assert.ok(anySnippet('JavaScript', at, keypoints).includes('await base64(image)'));
  assert.ok(anySnippet('cURL', at, keypoints).includes('"image":"<image.jpg as base64>"'));
});

test('a recording answers the words heard; a voice answer plays only when it is base64 audio', () => {
  assert.equal(heardOf({ text: ' hello there ' }), 'hello there');
  assert.equal(heardOf(' plain words '), 'plain words');
  assert.equal(heardOf([{ label: 'dog', score: 0.9 }]), '');          // a sound's labels are shown as labels, not words
  assert.equal(heardOf(null), '');
  assert.equal(madeAudioOf({ audio: 'UklGRg==', content_type: 'audio/wav' }), 'data:audio/wav;base64,UklGRg==');
  assert.equal(madeAudioOf({ audio: 'UklGRg==', content_type: 'text/html' }), 'data:audio/wav;base64,UklGRg==');   // never another type
  assert.equal(madeAudioOf({ audio: 'x"><script>' }), '');            // the server's answer is untrusted
  assert.equal(madeAudioOf({}), '');
});

test('a sealed torch module is tried with a tensor: nested numbers and a type, checked before the call (ADM-1533)', async () => {
  const { tensorBody, tensorAnswers, TENSOR_DTYPES } = await import('../src/api/taskTry.js');
  assert.equal(takesTaskTry('tensor', 'tensor'), true);
  assert.deepEqual(tensorBody('[[0.1, 2, 3]]', 'float64'), { body: { inputs: [[0.1, 2, 3]], dtype: 'float64' } });
  assert.deepEqual(tensorBody('5').body, { inputs: 5, dtype: 'float32' });
  assert.equal(tensorBody('').field, 'inputs');
  assert.match(tensorBody('[1, "a"]').error, /numbers only/);
  assert.match(tensorBody('[1, true]').error, /numbers only/);
  assert.match(tensorBody('[1, 2').error, /could not be read/);
  assert.match(tensorBody('[]').error, /1 to 1,000,000 numbers/);
  assert.match(tensorBody('[[[[[[[[[[1]]]]]]]]]]').error, /deeper than 8/);
  assert.equal(tensorBody('[1]', 'complex64').field, 'dtype');
  assert.deepEqual(TENSOR_DTYPES, ['float32', 'float64', 'int64']);
  // The answer is the server's: only {shape, values} are read, a value that is not a finite number shows as null.
  assert.deepEqual(tensorAnswers({ shape: [1, 2], values: [0.5, null] }), [{ name: 'output', shape: [1, 2], values: [0.5, null] }]);
  assert.deepEqual(tensorAnswers([{ shape: [1], values: [1] }, { logits: { shape: [2], values: [1, 'x'] } }]).map(t => [t.name, t.values]),
    [['output[0]', [1]], ['output[1].logits', [1, null]]]);
  assert.deepEqual(tensorAnswers({ shape: [-1], values: [] }), []);
  assert.deepEqual(tensorAnswers('text'), []);
});

test('a sealed YOLO model is tried with a photo, words and a confidence; its answer is drawn in the photo pixels', async () => {
  const { yoloBody, yoloAnswer, YOLO_NAMES_MAX, YOLO_NAME_MAX } = await import('../src/api/taskTry.js');
  assert.equal(takesTaskTry('yolo', 'segment'), true);
  assert.deepEqual(yoloBody({ image: 'QUJD', words: ' fish, Fish ,  small boat', threshold: 0.25 }),
    { body: { image: 'QUJD', classes: ['fish', 'small boat'], threshold: 0.25 } });
  assert.deepEqual(yoloBody({ image: 'QUJD' }), { body: { image: 'QUJD' } });               // words and confidence optional
  assert.equal(yoloBody({}).field, 'image');
  assert.equal(yoloBody({ image: 'QUJD', threshold: 1.2 }).field, 'threshold');
  assert.equal(yoloBody({ image: 'QUJD', words: 'x'.repeat(YOLO_NAME_MAX + 1) }).field, 'classes');
  assert.equal(yoloBody({ image: 'QUJD', words: Array.from({ length: YOLO_NAMES_MAX + 1 }, (_, i) => `n${i}`).join(',') }).field, 'classes');
  const made = yoloAnswer({ task: 'segment', objects: [
    { class: 'fish', score: 0.6, box: [0.1, 0.1, 0.5, 0.5], polygon: [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]] },
    { class: 'boat', score: 0.9, box: [0, 0, 1, 1], keypoints: [[0.5, 0.5, 0.9], [0.2, 0.2, 0.1], [0.3, 0.3, null]] },
    { class: 'bad', score: 0.99, box: [0, 0, 2, 1] }] }, 200, 100);
  assert.deepEqual(made.objects.map(o => [o.label, o.box, o.outline, o.points]), [
    ['boat', [0, 0, 200, 100], null, [[100, 50], [60, 30]]],
    ['fish', [20, 10, 100, 50], [[20, 10], [100, 10], [100, 50]], []]]);
  assert.deepEqual(yoloAnswer({ labels: [{ label: 'cat', score: 0.2 }, { label: 'dog', score: 0.7 }] }).labels.map(l => l.label), ['dog', 'cat']);
  assert.deepEqual(yoloAnswer({ depth: { png: 'iVBO', min: 0.5, max: 9 } }).depth, { url: 'data:image/png;base64,iVBO', min: 0.5, max: 9 });
  assert.equal(yoloAnswer({ depth: { png: 'x"><img', min: 0, max: 1 } }).depth, null);      // the server's answer is untrusted
});
