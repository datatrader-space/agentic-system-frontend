// @vitest-environment jsdom
// A picture and text project's model is tried on its Test page's chat, with photos in the person's message (ADM-1462
// live walk, 2026-12-08: its Test tab said "No model to test yet" and no page could send a photo to it). A language
// model's chat stays text only, with its Compare answers tab.
import { mount, flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi, beforeEach } from 'vitest';

const sent = [];
vi.mock('../../../training-data/src/api/llm.js', async (real) => {
  const actual = await real();
  return {
    ...actual,
    llmApi: {
      ...actual.llmApi,
      trials: vi.fn(async () => ({ choices: [{ kind: 'version', version: 1, label: 'pt-v1 (SFT, qwen2-vl)', base_model: 'qwen2-vl' }],
                                   trial: { state: 'ready', state_label: 'Ready', model: 'pt-v1', model_version: 1 },
                                   max_tokens: [64, 128, 256, 512], default_max_tokens: 256 })),
      trialMachines: vi.fn(async () => ({ machines: [] })),
      chat: vi.fn(async (ref, body) => { sent.push({ ref, body }); return { answer: 'A grey square.', completion_tokens: 4 }; }),
      compare: vi.fn(async () => ({ evaluations: [] })),
    },
  };
});
import LlmTest from '../../../training-data/src/components/LlmTest.vue';
import { llmApi } from '../../../training-data/src/api/llm.js';

const PHOTO = 'data:image/jpeg;base64,/9j/AAAA';
const mountFor = task => mount(LlmTest, { props: { project: { ref: 'shop', task, family: task === 'vision_qa' ? 'vision' : 'llm' } },
                                          global: { stubs: { MachinePicker: { template: '<div/>', props: ['modelValue'] } } } });

describe('the chat Test page of a picture and text model', () => {
  beforeEach(() => { sent.length = 0; vi.clearAllMocks(); });

  it('offers a photo, sends it before the question, and shows it in the person’s message', async () => {
    const w = mountFor('vision_qa');
    await flushPromises();
    expect(w.findAll('[role=tab]').map(t => t.text())).toEqual(['Chat']);          // no Compare answers for it
    expect(llmApi.compare).not.toHaveBeenCalled();
    const input = w.find('input[aria-label="Add a photo to your message"]');
    expect(input.exists()).toBe(true);
    expect(input.attributes('accept')).toBe('image/jpeg,image/png,image/webp');
    w.vm.attached = [{ url: PHOTO, name: 'lamp.jpg' }];                             // as choosePhotos leaves it
    await w.find('#llm-test-draft').setValue('What is it?');
    await w.findAll('button').find(b => /^\s*Send\s*$/.test(b.text())).trigger('click');
    await flushPromises();
    expect(sent).toHaveLength(1);
    expect(sent[0].body.messages).toEqual([{ role: 'user', content: [{ type: 'image_url', image_url: { url: PHOTO } },
                                                                    { type: 'text', text: 'What is it?' }] }]);
    expect(w.find('.llm-bubble--user img').attributes('src')).toBe(PHOTO);
    expect(w.text()).toContain('A grey square.');
    expect(w.vm.attached).toEqual([]);                                              // the next message starts with none
  });

  it('refuses a fifth photo in the conversation and a file that is not a photo, in words', async () => {
    const w = mountFor('vision_qa');
    await flushPromises();
    w.vm.messages = [{ role: 'user', content: 'a', photos: [PHOTO, PHOTO, PHOTO] }, { role: 'assistant', content: 'b' }];
    w.vm.attached = [{ url: PHOTO, name: 'four.jpg' }];
    await flushPromises();
    const photo = w.findAll('button').find(b => /Photo/.test(b.text()));
    expect(photo.attributes('disabled')).toBeDefined();
    w.vm.attached = [];
    const input = w.find('input[aria-label="Add a photo to your message"]');
    Object.defineProperty(input.element, 'files', { value: [new File(['GIF89a'], 'a.gif', { type: 'image/gif' })], configurable: true });
    await input.trigger('change');
    await flushPromises();
    expect(w.find('[role=alert]').text()).toContain('Choose a JPEG, PNG or WebP photo.');
  });
});

describe('the chat Test page of a language model', () => {
  it('stays text only, with Compare answers', async () => {
    const w = mountFor('llm_chat');
    await flushPromises();
    expect(w.findAll('[role=tab]').map(t => t.text())).toEqual(['Chat', 'Compare answers']);
    expect(w.find('input[aria-label="Add a photo to your message"]').exists()).toBe(false);
    await w.find('#llm-test-draft').setValue('Hi');
    await w.findAll('button').find(b => /^\s*Send\s*$/.test(b.text())).trigger('click');
    await flushPromises();
    expect(sent.at(-1).body.messages).toEqual([{ role: 'user', content: 'Hi' }]);
  });
});
