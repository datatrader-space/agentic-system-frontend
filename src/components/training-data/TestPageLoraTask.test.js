// @vitest-environment jsdom
// A LoRA is tried for the task it was trained for, which the backend sends as ``hf_task`` (app_api._served_as).
// Live, 2026-12-04 (ADM-1462 A3): the page read ``task``, which is never sent, so an Image to image LoRA was tried as
// text-to-image, with no "Photo to start from" and no way to give it the photo to edit.
import { mount, flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

const answer = { models: [] };
vi.mock('../../../training-data/src/api/trial.js', async (real) => {
  const actual = await real();
  return {
    ...actual,
    trialApi: {
      ...actual.trialApi,
      models: vi.fn(async () => answer),
      state: vi.fn(async () => ({ phase: 'off', may: { start: true }, idle_minutes: 15, trial: null })),
      machines: vi.fn(async () => ({ machines: [] })),
    },
  };
});
import TestPage from '../../../training-data/src/components/TestPage.vue';

const STUBS = { MachinePicker: { template: '<div/>', props: ['modelValue'], emits: ['update:modelValue'] } };

async function page(hfTask) {
  answer.models = [{ number: 1, name: 'instruct-pix2pix-lora', version: '1.0.0', served_form: 'diffusers-lora',
                     hf_task: hfTask, address: 'generate' }];
  const w = mount(TestPage, { props: { projectRef: 'fashn' }, global: { stubs: STUBS } });
  await flushPromises();
  return w;
}

describe('the Test page tries a LoRA for its own task', () => {
  it('an Image to image LoRA asks for the photo to start from and the instruction', async () => {
    const w = await page('image-to-image');
    const form = w.find('[data-test="lora-form"]');
    expect(form.exists()).toBe(true);
    expect(form.text()).toContain('Photo to start from');
    expect(form.find('#lora-image').exists()).toBe(true);
    expect(form.text()).toContain('Instruction');
    expect(form.find('#lora-prompt').attributes('placeholder')).toContain('Paint the walls light blue');
  });

  it('a text to image LoRA takes a prompt and no photo', async () => {
    const w = await page('text-to-image');
    const form = w.find('[data-test="lora-form"]');
    expect(form.find('#lora-image').exists()).toBe(false);
    expect(form.text()).toContain('Prompt');
    expect(form.find('#lora-prompt').attributes('placeholder')).toContain('trigger words');
  });
});
