// Trying a camera model AADML hosts (ADM-1445): the object detector, face, sound, search and vision models of Ready to
// use. Each is asked at its own address, published/<key>/camera/ (app_api.published_try_camera), with what its kind
// takes; training_models_data/camera_try.py is the server's contract, and these checks repeat its limits so that a try
// refused here costs no free try and no request. Before ADM-1445 the panel sent their photo to the walls address,
// which refused it. ADM-1448: a pose model (try_input 'photo') answers each person's box and body points.
import { skeletonLines } from '../allKinds.js';
import { COCO_POINTS, COCO_SKELETON, POINT_MIN_SCORE } from '../../../src/live/skeleton.js';

// What each kind's form asks for (camera_try.INPUTS; the catalogue row says it as ``try_input``).
export const CAMERA_INPUTS = { detector: 'photo', faces: 'photo', vision: 'photo_prompt', sounds: 'audio', search: 'texts', pose: 'photo' };
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PROMPT_MAX = 2000;
export const TEXTS_MAX = 16;
export const TEXT_MAX = 500;
export const DETECT_THRESHOLD = 0.5;
export const AUDIO_RATE = 16000;
export const AUDIO_MIN_SECONDS = 0.5;
export const AUDIO_MAX_SECONDS = 10;

// The kind of a camera model as its row or its state says it; '' for any other model.
export function cameraKind(row) {
  const kind = row?.camera_kind || '';
  return CAMERA_INPUTS[kind] ? kind : '';
}

// What the model does with a try, in one sentence, for the panel's heading (ADM-1445: a detector's said "marks walls,
// windows and doors in your photo"). A detector told what to find in words (YOLOE, YOLO-World: ``prompted``) finds what
// you name, with each one's outline when the model gives one (a segment model).
export function cameraWhat(kind, name, { prompted = false } = {}) {
  const who = name || 'This model';
  return {
    detector: prompted
      ? `${who} finds the objects you name in your photo (for example fish) and draws a box around each, with its outline when the model gives one.`
      : `${who} finds the objects it knows in your photo and draws a box around each.`,
    faces: `${who} finds each face in your photo and draws a box around it.`,
    pose: `${who} finds each person in your photo and marks the points of their body.`,
    vision: `${who} answers your question about a photo.`,
    sounds: `${who} names the sounds it hears in a short recording.`,
    search: `${who} turns each text into a list of numbers (a vector), so that similar texts can be found.`,
  }[kind] || `${who} answers what you send it.`;
}

// The lines of a texts box: each line one text, empty lines left out.
export const textLines = text => String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);

// What a detector that finds what it is told by words (YOLOE, YOLO-World: ``prompted``) is told, as
// ready_detector.words checks it: names split on commas, distinct, at most WORDS_MAX of at most WORD_MAX characters.
export const WORDS_MAX = 8;
export const WORD_MAX = 60;
export function wordsOf(text) {
  const out = [];
  for (const item of String(text || '').split(',')) {
    const name = item.split(/\s+/).filter(Boolean).join(' ');
    if (name && !out.some(o => o.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  if (!out.length) return { error: 'Write what to find, for example: fish', field: 'classes' };
  if (out.some(name => name.length > WORD_MAX)) return { error: `A name to find is longer than ${WORD_MAX} characters.`, field: 'classes' };
  if (out.length > WORDS_MAX) return { error: `Name at most ${WORDS_MAX} things to find, separated by commas.`, field: 'classes' };
  return { words: out };
}

// The fields one try sends, checked as the server checks them: ``{ fields: [[name, value], ...] }`` (a file is a
// Blob), or ``{ error, field }`` in words. A ``prompted`` detector is told ``words`` too.
export function cameraFields(kind, { file = null, prompt = '', texts = '', threshold = null, maxMb = 15, prompted = false, words = '' } = {}) {
  const input = CAMERA_INPUTS[kind];
  if (!input) return { error: 'This model is not tried this way.', field: '' };
  const fields = [];
  if (input === 'photo' || input === 'photo_prompt') {
    if (!file) return { error: 'Choose a photo.', field: 'file' };
    if (!PHOTO_TYPES.includes(file.type)) return { error: 'Choose a JPEG, PNG or WebP photo.', field: 'file' };
    if (file.size > maxMb * 1024 * 1024) return { error: `The photo is larger than ${maxMb} MB.`, field: 'file' };
    fields.push(['file', file]);
  }
  if (input === 'photo_prompt') {
    const asked = String(prompt || '').trim();
    if (!asked) return { error: 'Write what to ask about the photo.', field: 'prompt' };
    if (asked.length > PROMPT_MAX) return { error: `The question is longer than ${PROMPT_MAX} characters.`, field: 'prompt' };
    fields.push(['prompt', asked]);
  }
  if (kind === 'detector' && prompted) {
    const told = wordsOf(words);
    if (told.error) return told;
    fields.push(['classes', told.words.join(', ')]);
  }
  if (kind === 'detector' && threshold !== null && threshold !== '') {
    const value = Number(threshold);
    if (!Number.isFinite(value) || value < 0.05 || value > 0.99) return { error: 'The confidence is from 5% to 99%.', field: 'threshold' };
    fields.push(['threshold', String(value)]);
  }
  if (input === 'audio') {
    if (!file) return { error: 'Choose a recording.', field: 'file' };
    if (file.size > maxMb * 1024 * 1024) return { error: `The recording is larger than ${maxMb} MB.`, field: 'file' };
    fields.push(['file', file]);
  }
  if (input === 'texts') {
    const lines = textLines(texts);
    if (!lines.length) return { error: 'Write at least one text, one a line.', field: 'texts' };
    if (lines.length > TEXTS_MAX) return { error: `Write at most ${TEXTS_MAX} texts, one a line.`, field: 'texts' };
    const long = lines.findIndex(line => line.length > TEXT_MAX);
    if (long >= 0) return { error: `Text ${long + 1} is longer than ${TEXT_MAX} characters.`, field: 'texts' };
    fields.push(['texts', lines.join('\n')]);
  }
  return { fields };
}

const score = value => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const box = value => (Array.isArray(value) && value.length === 4 && value.every(v => typeof v === 'number' && Number.isFinite(v)) ? value : null);
// A segment model's outline in the photo's pixels (camera_try.ask): at least 3 points of two numbers, else null.
const outline = value => (Array.isArray(value) && value.length >= 3 && value.every(p => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === 'number' && Number.isFinite(v))) ? value : null);

// A pose model's 17 points are COCO's, with its skeleton lines and the least sure point drawn: one copy, shared with the
// live overlay (src/live/skeleton.js, ADM-1517).
export { COCO_POINTS, COCO_SKELETON, POINT_MIN_SCORE };

// One person of a pose answer: {box, score, points: [[x, y, score]] (the points drawn), lines: [[p, q]], count (all
// the points the model gave)}, or null when the box is not four numbers.
function posePerson(item) {
  const found = box(item?.box);
  if (!found) return null;
  const all = (Array.isArray(item?.keypoints) ? item.keypoints : [])
    .filter(p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(p => [p[0], p[1], score(p[2]) ?? 1]);
  // skeletonLines leaves out a line whose end has a third value of 0: a point below the floor is given 0 there.
  const marked = all.map(([x, y, s]) => [x, y, s >= POINT_MIN_SCORE ? s : 0]);
  const lines = all.length === COCO_POINTS ? skeletonLines(marked, COCO_SKELETON) : [];
  return { box: found, score: score(item?.score), points: marked.filter(p => p[2] > 0), lines, count: all.length };
}

// The line under a pose answer: how many people, and how many points each has.
export function poseCountLine(people) {
  const n = Array.isArray(people) ? people.length : 0;
  if (!n) return 'No person was found';
  const counts = [...new Set(people.map(p => p.count))];
  const who = `${n} ${n === 1 ? 'person' : 'people'}`;
  return counts.length === 1 && counts[0] ? `${who}, ${counts[0]} body points each` : who;
}

// The answer in the form the panel shows (app_api.published_try_camera: ``{kind, output, image, ...}``): the objects or
// faces found, most likely first, with their boxes in the photo's own pixels; the vision model's text; the sounds,
// most likely first; or the vectors' count, size and first numbers.
export function cameraAnswer(kind, body) {
  const output = body?.output || {};
  const image = body?.image && body.image.width > 0 && body.image.height > 0 ? { width: body.image.width, height: body.image.height } : null;
  if (kind === 'detector' || kind === 'faces') {
    const items = (Array.isArray(kind === 'detector' ? output.objects : output.faces) ? (kind === 'detector' ? output.objects : output.faces) : [])
      .map(item => ({ label: kind === 'faces' ? 'Face' : String(item?.class ?? 'Object'), score: score(item?.score), box: box(item?.box), ...(kind === 'detector' ? { outline: outline(item?.polygon) } : {}) }))
      .filter(item => item.box)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    return { kind, image, items };
  }
  if (kind === 'pose') {
    const people = (Array.isArray(output.people) ? output.people : []).map(posePerson).filter(Boolean)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    return { kind, image, people };
  }
  if (kind === 'vision') return { kind, image, text: typeof output.text === 'string' ? output.text : '' };
  if (kind === 'sounds') {
    const labels = Object.entries(output.labels && typeof output.labels === 'object' ? output.labels : {})
      .map(([label, value]) => ({ label, score: score(value) }))
      .filter(item => item.score !== null)
      .sort((a, b) => b.score - a.score);
    return { kind, image: null, labels };
  }
  const vectors = Array.isArray(output.vectors) ? output.vectors.filter(Array.isArray) : [];
  return { kind, image: null, count: vectors.length, dimensions: Number(output.dimensions) || (vectors[0]?.length ?? 0),
    preview: vectors.map(vector => vector.slice(0, 6).map(v => Math.round(Number(v) * 1000) / 1000)), vectors };
}

// Mono samples (numbers from -1 to 1) at ``rate``, as a 16-bit PCM WAV file's bytes.
export function encodeWav(samples, rate = AUDIO_RATE) {
  const count = samples.length;
  const buffer = new ArrayBuffer(44 + count * 2);
  const view = new DataView(buffer);
  const text = (at, words) => { for (let i = 0; i < words.length; i += 1) view.setUint8(at + i, words.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i += 1) {
    const s = Math.max(-1, Math.min(1, Number(samples[i]) || 0));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

// Why a recording of ``seconds`` cannot be sent, in words ('' when it can; a longer one is cut to its first 10 s).
export function audioRefusal(seconds) {
  if (!Number.isFinite(seconds) || seconds < AUDIO_MIN_SECONDS) return `The recording is shorter than ${AUDIO_MIN_SECONDS} s.`;
  return '';
}

// A percent for a score from 0 to 1.
export const percent = value => `${Math.round((Number(value) || 0) * 1000) / 10}%`;
