import test from 'node:test';
import assert from 'node:assert/strict';
import {
  itemMedia, takesClips, isItemTask, labelsWholePhoto, licenceWords, csvHeader, guessTimeColumn, segmentFaults, sortedSegments, clock,
  addSpan, spanPieces, itemLabelBody, draftOf, itemDraftMissing, photoExtrasBody, wholeOf, wholeMissing, boxOf, skeletonLines,
  parsePoints, parseLines, linesText, importWords, importProblems, emptyKeypoints, choosesLabelMode, singleLabel, toggleLabel,
  mediaNoun, headerComplete, kindGuide, TASK_FORMS,
} from '../src/allKinds.js';
import { readFileSync } from 'node:fs';
import { sourceLine } from '../src/api/dataset.js';

test('the items a project takes: an item task’s own media, and clips for Video generation beside its photos', () => {
  assert.deepEqual(['action', 'voice', 'text_entities', 'tabular', 'forecast'].map(itemMedia), ['video', 'audio', 'text', 'table', 'series']);
  assert.equal(itemMedia('video_generation'), 'video');
  assert.equal(takesClips('video_generation'), true);
  for (const task of ['segment', 'classify', 'image_generation', 'llm_chat', '']) assert.equal(itemMedia(task), '', task);
  assert.deepEqual(itemLabelBody('video_generation', { caption: 'A mug turning' }), { caption: 'A mug turning' });
  assert.deepEqual(draftOf('video_generation', { caption: 'x' }), { caption: 'x' });
  assert.match(itemDraftMissing('video_generation', { caption: '' }), /what happens in the clip/);
});

test('item tasks are the ones whose items are not photos; a language model is not one', () => {
  for (const task of ['action', 'speech_to_text', 'voice', 'sound_classify', 'text_classify', 'text_entities', 'embeddings', 'tabular', 'forecast']) assert.equal(isItemTask(task), true, task);
  for (const task of ['segment', 'detect', 'classify', 'keypoints', 'vision_qa', 'image_edit', 'depth', 'video_generation', 'llm_chat', '', undefined]) assert.equal(isItemTask(task), false, String(task));
  assert.deepEqual(['classify', 'vision_qa', 'image_edit', 'depth', 'segment'].map(labelsWholePhoto), [true, true, true, true, false]);
});

test('a research licence is said as information, never as a block', () => {
  assert.match(licenceWords({ paid_use: 'research' }), /research-only/);
  assert.equal(licenceWords({ paid_use: 'paid' }), 'Commercial use allowed');
  assert.match(licenceWords({ paid_use: 'terms' }), /conditions/);
  assert.equal(licenceWords({}), '');
});

test('a CSV header is read with its quotes, and a time column is guessed by its name only', () => {
  assert.deepEqual(csvHeader('﻿size, "rooms, total",price\n1,2,3'), ['size', 'rooms, total', 'price']);
  assert.deepEqual(csvHeader('a,"b ""x"""\r\n'), ['a', 'b "x"']);
  assert.deepEqual(csvHeader(''), []);
  assert.equal(guessTimeColumn(['shop', 'Date', 'sales']), 'Date');
  assert.equal(guessTimeColumn(['shop', 'sales']), '');
});

test('moments of a clip: sorted, start before end, inside the clip, with an action', () => {
  assert.deepEqual(sortedSegments([{ start: 3, end: 4 }, { start: 1, end: 2 }]).map(s => s.start), [1, 3]);
  assert.deepEqual(segmentFaults([{ start: 0.5, end: 2, label: 'fall' }], 3), []);
  assert.match(segmentFaults([{ start: 2, end: 1, label: 'fall' }], 3)[0], /start comes before its end/);
  assert.match(segmentFaults([{ start: 1, end: 9, label: 'fall' }], 3)[0], /the clip is 3.00 s/);
  assert.match(segmentFaults([{ start: 1, end: 2, label: '' }], 3)[0], /choose its action/);
  assert.equal(clock(65.25), '1:05.3');
});

test('a thing marked in a text is trimmed of spaces and never overlaps another', () => {
  const text = 'Sara lives in Lahore.';
  const one = addSpan([], text, 13, 21, 'city');             // " Lahore." selected with the space before
  assert.deepEqual(one.spans, [{ start: 14, end: 21, label: 'city' }]);
  assert.equal(text.slice(14, 21), 'Lahore.');
  assert.match(addSpan(one.spans, text, 15, 18, 'city').error, /marked already/);
  assert.match(addSpan([], text, 4, 5, 'city').error, /no letters/);
  assert.match(addSpan([], text, 0, 4, '').error, /class/);
  const two = addSpan(one.spans, text, 4, 0, 'person');      // selected backwards
  assert.deepEqual(two.spans.map(s => s.start), [0, 14]);
  assert.deepEqual(spanPieces(text, two.spans).map(p => [p.text, p.span?.label || '']),
    [['Sara', 'person'], [' lives in ', ''], ['Lahore.', 'city']]);
});

test('each item task sends exactly the label keys the backend reads, and reads them back', () => {
  assert.deepEqual(itemLabelBody('action', { segments: [{ start: 2.00049, end: 3, label: 'b' }, { start: 0, end: 1, label: 'a' }] }),
    { segments: [{ start: 0, end: 1, label: 'a' }, { start: 2, end: 3, label: 'b' }] });
  assert.deepEqual(itemLabelBody('voice', { transcript: 'Hello' }), { transcript: 'Hello' });
  assert.deepEqual(itemLabelBody('sound_classify', { label: 'glass' }), { label: 'glass' });
  assert.deepEqual(itemLabelBody('text_classify', { labels: ['spam'] }), { labels: ['spam'] });
  assert.deepEqual(itemLabelBody('embeddings', { positive: 'p', negative: ' ' }), { positive: 'p' });
  assert.deepEqual(itemLabelBody('tabular', { target: 'price', problem: 'regression' }), { target: 'price', problem: 'regression' });
  assert.deepEqual(itemLabelBody('forecast', { item_id: 'shop', timestamp: 'day', target: 'sales', horizon: '3', frequency: 'D' }),
    { item_id: 'shop', timestamp: 'day', target: 'sales', horizon: 3, frequency: 'D' });
  assert.deepEqual(itemLabelBody('forecast', { timestamp: 'day', target: 'sales', horizon: 3, frequency: 'D' }), { timestamp: 'day', target: 'sales', horizon: 3, frequency: 'D' });
  // The saved label (items.row ``label``) reads back as the same draft.
  assert.deepEqual(draftOf('embeddings', { pair: { positive: 'p' } }), { positive: 'p', negative: '' });
  assert.deepEqual(draftOf('forecast', { series: { timestamp: 'day', target: 'sales', horizon: 3, frequency: 'D' } }),
    { item_id: '', timestamp: 'day', target: 'sales', horizon: 3, frequency: 'D' });
  assert.deepEqual(draftOf('text_entities', { entities: [{ start: 0, end: 4, label: 'person' }] }), { entities: [{ start: 0, end: 4, label: 'person' }] });
  assert.deepEqual(draftOf('sound_classify', null), { label: '' });
});

test('Done says what is missing before it asks the server', () => {
  assert.match(itemDraftMissing('action', { segments: [] }), /at least one moment/);
  assert.equal(itemDraftMissing('action', { segments: [{ start: 0, end: 1, label: 'a' }] }, { duration: 2 }), '');
  assert.match(itemDraftMissing('speech_to_text', { transcript: '  ' }), /words said/);
  assert.match(itemDraftMissing('tabular', { target: 'x' }), /category or a number/);
  assert.match(itemDraftMissing('forecast', { timestamp: 't', target: 'v', horizon: '0', frequency: 'D' }), /steps ahead/);
  assert.equal(itemDraftMissing('forecast', { timestamp: 't', target: 'v', horizon: '7', frequency: 'D' }), '');
});

test('a whole-photo label sends its own keys, and an edit or a depth map names its file by id', () => {
  assert.deepEqual(photoExtrasBody('classify', { labels: ['kitchen'] }), { labels: ['kitchen'] });
  assert.deepEqual(photoExtrasBody('vision_qa', { mode: 'qa', question: 'Q', answer: 'A' }), { question: 'Q', answer: 'A', description: '' });
  assert.deepEqual(photoExtrasBody('vision_qa', { mode: 'description', description: 'D', question: 'old' }), { description: 'D', question: '', answer: '' });
  assert.deepEqual(photoExtrasBody('image_edit', { instruction: 'Paint it blue', editOutput: 'f1' }), { instruction: 'Paint it blue', edit_output: 'f1' });
  assert.deepEqual(photoExtrasBody('depth', { depth: 'f2' }), { depth: 'f2' });
  assert.deepEqual(photoExtrasBody('segment', {}), {});
  const saved = wholeOf({ labels: ['a'], qa: { question: 'Q', answer: 'A' }, edit: { instruction: 'I', output: { width: 4, height: 3, url: 'https://s3/e.png' } }, depth: { width: 4, height: 3, url: 'https://s3/d.png' } });
  assert.deepEqual([saved.labels, saved.mode, saved.question, saved.instruction, saved.editSaved, saved.depthSaved],
    [['a'], 'qa', 'Q', 'I', { width: 4, height: 3, url: 'https://s3/e.png' }, { width: 4, height: 3, url: 'https://s3/d.png' }]);
  assert.equal(saved.editOutput, '');              // a saved file is kept by not sending the key again
  assert.equal(wholeOf({ edit: { instruction: 'I', output: { width: 4, height: 3 } } }).editSaved.url, '');
  assert.equal(wholeOf(null).editSaved, null);
  assert.match(wholeMissing('image_edit', { instruction: 'I' }), /photo wanted/);
  assert.match(wholeMissing('vision_qa', { mode: 'qa', question: 'Q' }), /both/);
  assert.equal(wholeMissing('classify', { labels: ['a'] }), '');
});

test('a saved photo wanted or depth map is kept: a save that changes only the instruction names no file', () => {
  const saved = wholeOf({ edit: { instruction: 'Paint it blue', output: { width: 4, height: 3, url: 'u' } }, depth: { width: 4, height: 3, url: 'v' } });
  assert.deepEqual(photoExtrasBody('image_edit', { ...saved, instruction: 'Paint it green' }), { instruction: 'Paint it green' });
  assert.equal(wholeMissing('image_edit', { ...saved, instruction: 'Paint it green' }), '');
  assert.deepEqual(photoExtrasBody('depth', saved), {});
  assert.equal(wholeMissing('depth', saved), '');
  assert.match(wholeMissing('depth', wholeOf(null)), /16-bit/);
});

test('one label or several: a Classification or Text classification project says which, others never choose', () => {
  assert.deepEqual(['classify', 'text_classify', 'detect', 'sound_classify'].map(choosesLabelMode), [true, true, false, false]);
  assert.equal(singleLabel({ task: 'classify', multiLabel: false }), true);
  assert.equal(singleLabel({ task: 'text_classify', multi_label: false }), true);
  assert.equal(singleLabel({ task: 'classify', multiLabel: true }), false);
  assert.equal(singleLabel({ task: 'classify' }), false);          // a project that does not say allows several
  assert.equal(singleLabel({ task: 'detect', multiLabel: false }), false);
  assert.deepEqual(toggleLabel(['a'], 'b', true), ['b']);
  assert.deepEqual(toggleLabel(['b'], 'b', true), []);
  assert.deepEqual(toggleLabel(['a'], 'b', false), ['a', 'b']);
  assert.deepEqual(toggleLabel(['a', 'b'], 'a', false), ['b']);
});

test('the Versions and Train pages name a project’s own media, never photos for clips, recordings or texts', () => {
  assert.deepEqual(['segment', 'action', 'voice', 'text_classify', 'tabular', 'forecast', 'llm_chat'].map(t => mediaNoun(t)),
    ['photos', 'clips', 'recordings', 'texts', 'tables', 'series', 'photos']);
  assert.equal(mediaNoun('speech_to_text', 1), 'recording');
  assert.equal(mediaNoun('video_generation'), 'photos and clips');
  assert.equal(sourceLine({ photos: 3, new: 1, latest: 'v1' }, 'train_val', n => mediaNoun('action', n)), '3 clips with an approved label can go into a Training / validation version (1 new since v1).');
  assert.match(sourceLine({ photos: 1, new: 1 }, 'train_val'), /^1 photo with/);
});

test('the first line of a CSV is complete at a line end outside quotes', () => {
  assert.equal(headerComplete('date,sales'), false);
  assert.equal(headerComplete('date,sales\n2026'), true);
  assert.equal(headerComplete('"a\nb",c'), false);
  assert.equal(headerComplete('"a\nb",c\r\n1,2'), true);
});

test('keypoints: a box of four corners, its skeleton lines between marked points, and a class skeleton typed', () => {
  assert.deepEqual(boxOf([[10, 5], [40, 5], [40, 25], [10, 25]]), [10, 5, 30, 20]);
  assert.deepEqual(emptyKeypoints(['a', 'b']), [[0, 0, 0], [0, 0, 0]]);
  const points = [[1, 1, 2], [2, 2, 1], [0, 0, 0]];
  assert.deepEqual(skeletonLines(points, [[1, 2], [2, 3]]), [[[1, 1, 2], [2, 2, 1]]]);
  assert.deepEqual(parsePoints(' nose \n\nleft eye\n'), ['nose', 'left eye']);
  assert.deepEqual(parseLines('1-2, 2–3; 3-1', 3), { lines: [[1, 2], [2, 3], [3, 1]], error: '' });
  assert.match(parseLines('1-4', 3).error, /“1-4” is not a line/);
  assert.match(parseLines('2-2', 3).error, /two different/);
  assert.equal(linesText([[1, 2], [3, 4]]), '1-2, 3-4');
});

test('an import is said in counts, and its refused rows and labels to fix are listed with why', () => {
  assert.equal(importWords({ items: 2, already: 1, rejected: 1, made: { approved: 1, to_fix: 1 } }), '2 added, 1 already here, 1 refused. Labels: 1 approved, 1 to fix.');
  assert.equal(importWords({ items: 0, made: {} }), '0 added.');
  assert.deepEqual(importProblems([{ name: 'row 1', state: 'added', label: 'approved' }, { name: 'row 2', state: 'rejected', detail: 'no text' },
    { name: 'a.wav', state: 'added', label: 'to_fix', label_detail: 'the checks found 1 thing(s)' }]),
  [{ name: 'row 2', why: 'no text' }, { name: 'a.wav', why: 'the checks found 1 thing(s)' }]);
});

test('every kind opens its own step-by-step guide from the project column; an older project with no kind has none', () => {
  // ADM-1437 Part C: a guide a kind (backend agent/training_help kinds_*.py, slug td-kind-<task>).
  assert.equal(kindGuide('image_edit'), '#help/td-kind-image-edit');   // the Help address takes hyphens, never underscores
  assert.equal(kindGuide('fmw_walls'), '#help/td-kind-fmw-walls');
  for (const task of Object.keys(TASK_FORMS)) assert.match(kindGuide(task), /^#help\/td-kind-[a-z0-9-]+$/);
  assert.equal(kindGuide(''), '');
  assert.equal(kindGuide('nothing_like_it'), '');
  assert.equal(Object.keys(TASK_FORMS).length, 21);
  const app = readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8');
  assert.match(app, /<a v-if="kindGuide\(selected\.task\)" class="project-guide-link" :href="kindGuide\(selected\.task\)">How to train this kind, step by step<\/a>/);
});
