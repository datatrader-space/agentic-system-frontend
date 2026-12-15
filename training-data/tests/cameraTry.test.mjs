// ADM-1445: a camera model AADML hosts (object detector, faces, sounds, search, vision) is tried at its own address with
// what its kind takes; before, the panel sent its photo to the walls address and was refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAMERA_INPUTS, cameraKind, cameraWhat, cameraFields, cameraAnswer, encodeWav, audioRefusal, textLines, TEXTS_MAX, TEXT_MAX, PROMPT_MAX,
  COCO_SKELETON, POINT_MIN_SCORE, poseCountLine, wordsOf, WORDS_MAX, WORD_MAX } from '../src/api/cameraTry.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const photo = (type = 'image/jpeg', size = 1000) => ({ type, size, name: 'room.jpg' });

test('each camera kind asks for what the server takes (camera_try.INPUTS)', () => {
  assert.deepEqual(CAMERA_INPUTS, { detector: 'photo', faces: 'photo', vision: 'photo_prompt', sounds: 'audio', search: 'texts', pose: 'photo' });
  assert.equal(cameraKind({ camera_kind: 'pose' }), 'pose');
  assert.equal(cameraKind({ camera_kind: 'detector' }), 'detector');
  assert.equal(cameraKind({ camera_kind: 'walls' }), '');
  assert.equal(cameraKind(null), '');
});

test('the heading says what each kind does, never "walls, windows and doors"', () => {
  for (const kind of Object.keys(CAMERA_INPUTS)) {
    const words = cameraWhat(kind, 'RF-DETR Nano');
    assert.match(words, /^RF-DETR Nano /);
    assert.doesNotMatch(words, /walls/);
  }
  assert.match(cameraWhat('detector', 'X'), /box around each/);
  // A YOLOE or YOLO-World model finds what you name, never "the objects it knows".
  const named = cameraWhat('detector', 'YOLOE-26 L', { prompted: true });
  assert.match(named, /^YOLOE-26 L finds the objects you name in your photo \(for example fish\)/);
  assert.match(named, /outline/);
  assert.doesNotMatch(named, /it knows/);
  assert.match(cameraWhat('sounds', 'X'), /sounds/);
});

test('a photo try sends the photo (and a detector its confidence); a wrong photo is refused before sending', () => {
  const file = photo();
  assert.deepEqual(cameraFields('detector', { file, threshold: 0.4 }).fields, [['file', file], ['threshold', '0.4']]);
  assert.deepEqual(cameraFields('faces', { file, threshold: 0.4 }).fields, [['file', file]]);
  assert.deepEqual(cameraFields('detector', {}), { error: 'Choose a photo.', field: 'file' });
  assert.equal(cameraFields('detector', { file: photo('image/gif') }).field, 'file');
  assert.match(cameraFields('detector', { file: photo('image/png', 16 * 1024 * 1024), maxMb: 15 }).error, /larger than 15 MB/);
  assert.equal(cameraFields('detector', { file, threshold: 1.5 }).field, 'threshold');
});

test('YOLOE and YOLO-World (prompted) are told what to find; none, too many or too long is refused before sending', () => {
  const file = photo();
  assert.deepEqual(cameraFields('detector', { file, threshold: 0.25, prompted: true, words: ' fish ,Fish, small  boat' }).fields,
    [['file', file], ['classes', 'fish, small boat'], ['threshold', '0.25']]);
  assert.deepEqual(cameraFields('detector', { file, prompted: true, words: ' , ' }), { error: 'Write what to find, for example: fish', field: 'classes' });
  assert.equal(cameraFields('detector', { file, prompted: true, words: Array.from({ length: WORDS_MAX + 1 }, (_, i) => `t${i}`).join(',') }).field, 'classes');
  assert.equal(cameraFields('detector', { file, prompted: true, words: 'x'.repeat(WORD_MAX + 1) }).field, 'classes');
  // A detector that knows its own classes is never sent words.
  assert.deepEqual(cameraFields('detector', { file, words: 'fish' }).fields, [['file', file]]);
  assert.deepEqual(wordsOf('cat'), { words: ['cat'] });
});

test('the outline of a segment model is kept in the answer, a broken one is dropped', () => {
  const made = cameraAnswer('detector', { image: { width: 100, height: 80 }, output: { objects: [
    { class: 'fish', score: 0.8, box: [1, 2, 30, 40], polygon: [[1, 2], [30, 2], [30, 40]] },
    { class: 'fish', score: 0.6, box: [50, 2, 90, 40], polygon: [[1, 2], ['x', 2], [30, 40]] }] } });
  assert.deepEqual(made.items.map(o => o.outline), [[[1, 2], [30, 2], [30, 40]], null]);
  const vue = read('../src/components/CameraTry.vue');
  assert.match(vue, /data-test="camera-words"/);
  assert.match(vue, /<polygon v-if="o.outline"/);
  assert.match(read('../src/components/WorkspaceModels.vue'), /:prompted="Boolean\(trying.prompted\)"/);
});

test('a vision try sends a photo and a question of at most 2000 characters', () => {
  const file = photo();
  assert.deepEqual(cameraFields('vision', { file, prompt: '  What is on the table? ' }).fields, [['file', file], ['prompt', 'What is on the table?']]);
  assert.equal(cameraFields('vision', { file, prompt: ' ' }).field, 'prompt');
  assert.equal(cameraFields('vision', { file, prompt: 'x'.repeat(PROMPT_MAX + 1) }).field, 'prompt');
});

test('a search try sends 1 to 16 texts of at most 500 characters, one a line', () => {
  assert.deepEqual(textLines('a\n\n  b \r\nc'), ['a', 'b', 'c']);
  assert.deepEqual(cameraFields('search', { texts: 'red sofa\n\ntwo chairs' }).fields, [['texts', 'red sofa\ntwo chairs']]);
  assert.equal(cameraFields('search', { texts: '\n' }).field, 'texts');
  assert.equal(cameraFields('search', { texts: Array(TEXTS_MAX + 1).fill('a').join('\n') }).field, 'texts');
  assert.match(cameraFields('search', { texts: `ok\n${'x'.repeat(TEXT_MAX + 1)}` }).error, /^Text 2 /);
});

test('a sound try sends a recording; one shorter than half a second is refused', () => {
  const file = { type: 'audio/wav', size: 1000 };
  assert.deepEqual(cameraFields('sounds', { file }).fields, [['file', file]]);
  assert.equal(cameraFields('sounds', {}).field, 'file');
  assert.match(audioRefusal(0.2), /shorter than 0.5 s/);
  assert.equal(audioRefusal(12), '');
});

test('the recording is sent as the WAV the model takes: 16-bit PCM, mono, 16,000 Hz', () => {
  const bytes = encodeWav([0, 1, -1, 0.5], 16000);
  const view = new DataView(bytes.buffer);
  const text = (at, n) => String.fromCharCode(...bytes.slice(at, at + n));
  assert.equal(text(0, 4), 'RIFF'); assert.equal(text(8, 4), 'WAVE'); assert.equal(text(36, 4), 'data');
  assert.equal(view.getUint16(20, true), 1);       // PCM
  assert.equal(view.getUint16(22, true), 1);       // mono
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 8);
  assert.deepEqual([1, 2, 3].map(i => view.getInt16(44 + i * 2, true)), [32767, -32768, 16383]);
});

test('the answers: boxes most likely first, sounds most likely first, vectors with their first numbers', () => {
  const objects = cameraAnswer('detector', { output: { objects: [{ class: 'chair', score: 0.6, box: [1, 2, 3, 4] }, { class: 'sofa', score: 0.9, box: [5, 6, 7, 8] }, { class: 'bad', score: 0.99, box: [1] }] },
    image: { width: 640, height: 480 } });
  assert.deepEqual(objects.items.map(o => o.label), ['sofa', 'chair']);
  assert.deepEqual(objects.image, { width: 640, height: 480 });
  const faces = cameraAnswer('faces', { output: { faces: [{ box: [0, 0, 10, 10], score: 0.8 }] }, image: { width: 10, height: 10 } });
  assert.deepEqual(faces.items, [{ label: 'Face', score: 0.8, box: [0, 0, 10, 10] }]);
  assert.equal(cameraAnswer('vision', { output: { text: 'A lamp.' } }).text, 'A lamp.');
  assert.deepEqual(cameraAnswer('sounds', { output: { labels: { Speech: 0.2, Music: 0.7 } } }).labels.map(l => l.label), ['Music', 'Speech']);
  const search = cameraAnswer('search', { output: { vectors: [[0.12345, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]], dimensions: 7 } });
  assert.equal(search.count, 1); assert.equal(search.dimensions, 7);
  assert.deepEqual(search.preview, [[0.123, 0.2, 0.3, 0.4, 0.5, 0.6]]);
});

test('the Try panel tries a camera model with CameraTry at its own address, not as a photo to the walls address', () => {
  const panel = read('../src/components/WorkspaceModels.vue');
  assert.match(panel, /<CameraTry v-else-if="state && cameraTryKind"/);
  assert.ok(panel.indexOf('<CameraTry') < panel.indexOf('<template v-else-if="state">'), 'the camera form comes before the photo form');
  assert.match(panel, /publishedApi\.camera\(key, fields\)/);
  assert.match(read('../src/api/workspace.js'), /published\/\$\{enc\(key\)\}\/camera\//);
});

// ADM-1448: a pose model is tried with a photo and answers {people: [{box, score, keypoints: [[x, y, score], ...]}]} in
// the photo's pixels (training_models_data/camera_try.py).
const person = (n, { s = 0.9, low = [] } = {}) => ({ box: [10, 20, 110, 220], score: s,
  keypoints: Array.from({ length: n }, (_, i) => [10 + i, 20 + i, low.includes(i) ? 0.1 : 0.8]) });

test('a pose model is tried with a photo, checked as a detector photo is', () => {
  assert.match(cameraWhat('pose', 'YOLO Pose'), /each person.*points of their body/);
  assert.deepEqual(cameraFields('pose', {}), { error: 'Choose a photo.', field: 'file' });
  assert.equal(cameraFields('pose', { file: photo('image/gif') }).field, 'file');
  const made = cameraFields('pose', { file: photo(), threshold: 0.4 });
  assert.deepEqual(made.fields.map(([name]) => name), ['file'], 'no threshold is sent for a pose model');
});

test('a pose answer: people most likely first, 17 points joined by COCO lines, other counts points only', () => {
  const answer = cameraAnswer('pose', { output: { people: [person(17, { s: 0.5 }), person(17, { s: 0.95 }), { box: [1], keypoints: [] }] },
    image: { width: 640, height: 480 } });
  assert.equal(answer.people.length, 2, 'a person without a box of four numbers is left out');
  assert.deepEqual(answer.people.map(p => p.score), [0.95, 0.5]);
  assert.deepEqual(answer.image, { width: 640, height: 480 });
  assert.equal(answer.people[0].lines.length, COCO_SKELETON.length);
  assert.equal(answer.people[0].points.length, 17);
  assert.deepEqual(answer.people[0].lines[0], [[25, 35, 0.8], [23, 33, 0.8]], 'line 16-14 joins the left ankle and knee');
  const other = cameraAnswer('pose', { output: { people: [person(5)] } });
  assert.equal(other.people[0].lines.length, 0); assert.equal(other.people[0].points.length, 5);
});

test('a point the model is unsure of is not drawn, nor a line to it', () => {
  const answer = cameraAnswer('pose', { output: { people: [person(17, { low: [0] })] } });  // the nose at 0.1
  assert.ok(POINT_MIN_SCORE > 0.1);
  const p = answer.people[0];
  assert.equal(p.points.length, 16); assert.equal(p.count, 17);
  assert.equal(p.lines.length, COCO_SKELETON.length - 2, 'the two lines to the nose (1-2, 1-3) are left out');
  const noScore = cameraAnswer('pose', { output: { people: [{ box: [0, 0, 5, 5], keypoints: [[1, 2], [3, 'x']] }] } });
  assert.deepEqual(noScore.people[0].points, [[1, 2, 1]], 'a point without a score is drawn; a bad point is left out');
  assert.equal(noScore.people[0].score, null);
});

test('the count line under a pose answer', () => {
  assert.equal(poseCountLine([]), 'No person was found');
  assert.equal(poseCountLine([{ count: 17 }]), '1 person, 17 body points each');
  assert.equal(poseCountLine([{ count: 17 }, { count: 17 }]), '2 people, 17 body points each');
  assert.equal(poseCountLine([{ count: 17 }, { count: 5 }]), '2 people');
});

test('CameraTry draws each person: the box, the lines and the points, with the count line', () => {
  const view = read('../src/components/CameraTry.vue');
  assert.match(view, /v-else-if="kind === 'pose'"/);
  assert.match(view, /poseCountLine\(people\)/);
  assert.match(view, /v-for="\(\[p, q\], j\) in person\.lines"/);
  assert.match(view, /v-for="\(p, j\) in person\.points"/);
});
