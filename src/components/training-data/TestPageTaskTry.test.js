// @vitest-environment jsdom
// A model that is not tried with a photo is tried on its project's Test page with its own input (ADM-1462 A2). Live,
// 2026-12-04: the page took a photo only, so speech, sound, voice, action, text, entities, table and forecast models
// could not be tried in their project.
import { mount, flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

const called = [];
vi.mock('../../../training-data/src/api/trial.js', async (real) => {
  const actual = await real();
  return {
    ...actual,
    trialApi: {
      ...actual.trialApi,
      models: vi.fn(async () => ({ models: [{ number: 3, name: 'distilbert', version: '1.0.0', served_form: 'hf',
                                               hf_task: 'text-classification', input_form: 'text', address: 'call' }] })),
      state: vi.fn(async () => ({ phase: 'ready', via: 'test_server', may: { start: false, stop: true }, idle_minutes: 15, trial: { state: 'ready' } })),
      machines: vi.fn(async () => ({ machines: [] })),
      call: vi.fn(async (ref, number, input) => { called.push({ ref, number, input }); return { output: [{ label: 'positive', score: 0.98 }] }; }),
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
