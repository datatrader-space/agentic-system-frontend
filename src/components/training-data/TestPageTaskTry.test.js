// @vitest-environment jsdom
// A model that is not tried with a photo is tried on its project's Test page with its own input (ADM-1462 A2). Live,
// 2026-12-04: the page took a photo only, so speech, sound, voice, action, text, entities, table and forecast models
// could not be tried in their project.
import { mount, flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

const called = [];
let models = [{ number: 3, name: 'distilbert', version: '1.0.0', served_form: 'hf', hf_task: 'text-classification', input_form: 'text', address: 'call' }];
let reply = { output: [{ label: 'positive', score: 0.98 }] };
let rentedNote = '';
let idle = false;
vi.mock('../../../training-data/src/api/trial.js', async (real) => {
  const actual = await real();
  return {
    ...actual,
    trialApi: {
      ...actual.trialApi,
      models: vi.fn(async () => ({ models, rented_refused: rentedNote })),
      state: vi.fn(async () => (idle ? { phase: 'idle', via: null, may: { start: true, stop: false }, idle_minutes: 15, trial: null }
                                    : { phase: 'ready', via: 'test_server', may: { start: false, stop: true }, idle_minutes: 15, trial: { state: 'ready' } })),
      machines: vi.fn(async () => ({ machines: [] })),
      call: vi.fn(async (ref, number, input) => { called.push({ ref, number, input }); return reply; }),
    },
  };
});
import TestPage from '../../../training-data/src/components/TestPage.vue';

describe('the Test page tries a text model with a text', () => {
  it('shows the text form, not the photo picker, and sends the text to the model\'s test server', async () => {
    const w = mount(TestPage, { props: { projectRef: 'reviews' },
                                global: { stubs: { MachinePicker: { template: '<div/>', props: ['modelValue'] } } } });
    await flushPromises();
    expect(w.find('input[aria-label="Choose a photo to test"]').exists()).toBe(false);
    expect(w.text()).not.toContain('Prediction results');
    expect(w.text()).not.toMatch(/To try a photo|without a photo|Each photo you try/);   // a text model is not tried with a photo (live, 2026-12-04)
    expect(w.text()).toContain('It stops by itself after 15 minutes unused.');
    expect(w.text()).not.toContain('photos tried');
    const box = w.find('textarea');
    expect(box.exists()).toBe(true);
    await box.setValue('What a lovely day');
    expect(w.find('form.try-form button[type="submit"]').text()).toContain('Label it');
    await w.find('form.try-form').trigger('submit');
    await flushPromises();
    expect(called).toEqual([{ ref: 'reviews', number: 3, input: { inputs: 'What a lovely day' } }]);
    expect(w.text()).toContain('positive');
  });
});

const mountPage = async () => {
  const w = mount(TestPage, { props: { projectRef: 'sounds' }, global: { stubs: { MachinePicker: { template: '<div/>', props: ['modelValue'] } } } });
  await flushPromises();
  return w;
};

describe('the Test page tries an audio model (ADM-1462: speech, sound and voice models had only the photo picker)', () => {
  it('sends a recording to a sound model and shows its labels', async () => {
    called.length = 0;
    models = [{ number: 1, name: 'ast', version: '1.0.0', served_form: 'hf', hf_task: 'audio-classification', input_form: 'audio', address: 'call' }];
    reply = { output: [{ label: 'dog bark', score: 0.91 }, { label: 'speech', score: 0.05 }] };
    const w = await mountPage();
    expect(w.find('input[aria-label="Choose a photo to test"]').exists()).toBe(false);
    const input = w.find('input[aria-label="Choose a recording to try"]');
    expect(input.exists()).toBe(true);
    const clip = new File([new Uint8Array([82, 73, 70, 70])], 'bark.wav', { type: 'audio/wav' });
    Object.defineProperty(input.element, 'files', { value: [clip], configurable: true });
    await input.trigger('change');
    await flushPromises();
    expect(called).toEqual([{ ref: 'sounds', number: 1, input: clip }]);
    expect(w.text()).toContain('dog bark');
    expect(w.text()).toContain('91%');
  });

  it('shows the words a speech model heard', async () => {
    models = [{ number: 2, name: 'whisper', version: '1.0.0', served_form: 'hf', hf_task: 'automatic-speech-recognition', input_form: 'audio', address: 'call' }];
    reply = { output: { text: 'Hello from the shop' } };
    const w = await mountPage();
    const input = w.find('input[aria-label="Choose a recording to try"]');
    Object.defineProperty(input.element, 'files', { value: [new File([new Uint8Array([1])], 'a.wav', { type: 'audio/wav' })], configurable: true });
    await input.trigger('change');
    await flushPromises();
    expect(w.find('[data-test="heard"]').text()).toBe('Hello from the shop');
  });

  it('sends words to a voice model and plays the audio it made', async () => {
    called.length = 0;
    models = [{ number: 4, name: 'speecht5', version: '1.0.0', served_form: 'hf', hf_task: 'text-to-speech', input_form: 'speech', address: 'call' }];
    reply = { output: { audio: 'UklGRg==', content_type: 'audio/wav' } };
    const w = await mountPage();
    await w.find('#say-text').setValue('Welcome to the shop');
    await w.find('form[data-test="speech-form"]').trigger('submit');
    await flushPromises();
    expect(called).toEqual([{ ref: 'sounds', number: 4, input: { inputs: 'Welcome to the shop' } }]);
    expect(w.find('[data-test="made-audio"]').attributes('src')).toBe('data:audio/wav;base64,UklGRg==');
    expect(w.text()).toContain('Download the audio');
  });
});

describe('the Test page picker follows the data-use answer of the project (the owner, 2026-12-04)', () => {
  it('hands the reason to the machine picker, which then offers your own machines only', async () => {
    rentedNote = "The project's data-use answers keep the data on AADML's own servers. So it trains on your own machines only.";
    idle = true;
    models = [{ number: 3, name: 'distilbert', version: '1.0.0', served_form: 'hf', hf_task: 'text-classification', input_form: 'text', address: 'call' }];
    const Picker = { name: 'MachinePicker', template: '<div/>', props: ['modelValue', 'rentedRefused', 'load', 'disabled'] };
    const w = mount(TestPage, { props: { projectRef: 'reviews' }, global: { stubs: { MachinePicker: Picker } } });
    await flushPromises();
    expect(w.findComponent(Picker).props('rentedRefused')).toBe(rentedNote);
    rentedNote = ''; idle = false;
  });
});

describe('a search and similarity model answers its vector, not labels (live, 2026-12-07)', () => {
  it('titles the numbers "Its vector" with how many there are', async () => {
    models = [{ number: 5, name: 'bge', version: '1.0.0', served_form: 'hf', hf_task: 'feature-extraction', input_form: 'text', address: 'call' }];
    reply = { output: [[0.1, -0.2, 0.3]] };
    const w = mount(TestPage, { props: { projectRef: 'search' }, global: { stubs: { MachinePicker: { template: '<div/>', props: ['modelValue'] } } } });
    await flushPromises();
    await w.find('textarea').setValue('lamps in Lahore');
    await w.find('form.try-form').trigger('submit');
    await flushPromises();
    expect(w.text()).toContain('Its vector (3 numbers)');
    expect(w.find('.task-answer h3').text()).not.toBe('Labels');
  });
});
