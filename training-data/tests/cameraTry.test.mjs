// ADM-1445: a camera model AADML hosts (object detector, faces, sounds, search, vision) is tried at its own address with
// what its kind takes; before, the panel sent its photo to the walls address and was refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAMERA_INPUTS, cameraKind, cameraWhat, cameraFields, cameraAnswer, encodeWav, audioRefusal, textLines, TEXTS_MAX, TEXT_MAX, PROMPT_MAX } from '../src/api/cameraTry.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const photo = (type = 'image/jpeg', size = 1000) => ({ type, size, name: 'room.jpg' });

test('each camera kind asks for what the server takes (camera_try.INPUTS)', () => {
  assert.deepEqual(CAMERA_INPUTS, { detector: 'photo', faces: 'photo', vision: 'photo_prompt', sounds: 'audio', search: 'texts' });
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
