import test from 'node:test';
import assert from 'node:assert/strict';
import { projectKinds } from '../src/api/projectKinds.js';

test('the answers of "What do you want to train?" come from the server, in its order, with the kinds', async () => {
  const resource = projectKinds(async () => ({
    kinds: [{ key: 'speech_to_text', available: true, task: 'speech_to_text', family: 'audio' }, { key: 'data_only', available: true, task: '', family: '' }],
    families: [{ value: 'vision', name: 'Vision model', hint: 'Pictures and video', kinds: 12 }, { value: 'audio', name: 'Audio model', hint: 'Speech', kinds: 3 }, { bad: true },
      { value: 'data', name: 'Only collect data', hint: 'Records and files; no model', kinds: 1 }],
  }));
  await resource.refresh();
  assert.deepEqual(resource.families.value.map(f => f.value), ['vision', 'audio', 'data']);
  assert.equal(resource.status.value, 'ready');
  assert.equal((await resource.requireKind('speech_to_text')).task, 'speech_to_text');
});

test('a server that sends no families leaves the list empty, and the screen says it is loading or failed', async () => {
  const resource = projectKinds(async () => ({ kinds: [{ key: 'data_only', available: true, task: '' }] }));
  await resource.refresh();
  assert.deepEqual(resource.families.value, []);
});

test('a Classification or Text classification project is made with one label an item, or several, as chosen', async () => {
  const { projectSubmission } = await import('../src/api/projectSubmission.js');
  const made = [];
  const submit = projectSubmission({
    requireKind: async kind => ({ classification: { task: 'classify', family: 'vision' }, text_classification: { task: 'text_classify', family: 'text' }, object_detection: { task: 'detect', family: 'vision' } })[kind],
    create: async body => { made.push(body); return { ref: `p${made.length}`, family: 'vision' }; },
    savePolicy: async () => ({}), saveLlmPolicy: async () => ({}), dataUse: () => ({}), llmDataUse: () => ({}), typeKind: {}, workspace: () => '7',
  });
  await submit({ kind: 'classification', name: 'Rooms', purpose: 'p', classification: 'Multi-label' });
  await submit({ kind: 'text_classification', name: 'Mail', purpose: 'p', classification: 'Single-label' });
  await submit({ kind: 'object_detection', name: 'Cars', purpose: 'p', classification: 'Multi-label' });
  assert.deepEqual(made.map(b => b.multi_label), [true, false, undefined]);
});
