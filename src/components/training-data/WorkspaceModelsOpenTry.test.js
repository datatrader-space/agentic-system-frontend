// @vitest-environment jsdom
// One Try side panel for every model (owner, 2026-11-30: "why only works try it panel for ready to use models but not
// for the open models try it button"). A workspace's open model's Try it opens the same side panel a ready-to-use
// model's does, with the form of its kind and task, its own words (its own model, charged by the second, never free)
// and the same Escape and focus behaviour. The old inline section under the Open models list is gone.
import { mount, flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
const OPEN_MODEL = '00000000-0000-4000-8000-000000000007';

const OPEN_ROW = { id: OPEN_MODEL, key: 'open-0123456789abcdef', repo: 'fashn-ai/fashn-vton-1.5', name: 'fashn-vton-1.5',
  kind: 'image_gen', task: 'virtual-try-on', state: 'ready', state_label: 'Ready', served: 'platform', use: null,
  may: { use: true, try: true, train: false } };
const READY_ROW = { key: 'flux-small', name: 'FLUX small', kind: 'Text to image', family: 'vision', call: 'media',
  media_task: 'text-to-image', served: 'platform', publisher: 'AADML', description: 'Makes images.', licence: 'Apache-2.0',
  use: null, not_tried: '', usable: true };
// The open model's state as app_api._platform_state answers it: on AADML's GPU, never hosted, never free.
const openState = (over = {}) => ({ key: OPEN_ROW.key, name: OPEN_ROW.name, phase: 'ready', served: 'platform', call: 'media',
  media_task: 'virtual-try-on', price: '$1.69 an hour of GPU', idle_minutes: 15, max_mb: 15, refused: '', machine: null,
  running_on: null, may: { start: false, stop: true }, ...over });
const readyState = () => ({ key: READY_ROW.key, name: READY_ROW.name, phase: 'ready', served: 'platform', hosted: true, call: 'media',
  media_task: 'text-to-image', free_per_day: 20, free_left: 20, price_per_image: '$0.002 an image', may: { start: false, stop: false } });

const state = vi.fn();
const generate = vi.fn();
vi.mock('../../../training-data/src/api/workspace.js', async original => ({
  ...(await original()),
  workspaceApi: {
    models: vi.fn(async () => ({ models: [], catalogue: [READY_ROW], open_models: [OPEN_ROW], may: { try: true } })),
    deployments: vi.fn(async () => ({ projects: [] })),
  },
  publishedApi: { state: (...a) => state(...a), generate: (...a) => generate(...a), act: vi.fn(), machines: vi.fn(async () => ({ machines: [] })),
    predict: vi.fn(), chat: vi.fn(), tryConversation: vi.fn() },
}));

const STUBS = {
  // The Open models list: its Try it emits the workspace's open model row, as OpenModels.vue does.
  OpenModels: { props: ['usable'], emits: ['try', 'use', 'changed'], template: '<button class="stub-open-try" @click="$emit(\'try\', usable[0])">Try it</button>' },
  UiDialog: { props: ['open', 'title'], template: '<div v-if="open"><slot/></div>' },
  AssistantChat: true, MachinePicker: true, DownloadBar: true, DeploymentMetrics: true,
};
let wrapper = null;
afterEach(() => { wrapper?.unmount(); wrapper = null; state.mockReset(); generate.mockReset(); });

async function page() {
  const { default: WorkspaceModels } = await import('../../../training-data/src/components/WorkspaceModels.vue');
  wrapper = mount(WorkspaceModels, { attachTo: document.body, global: { stubs: STUBS } });
  await flushPromises();
  return wrapper;
}
const tab = (w, name) => w.findAll('[role="tab"]').find(b => b.text().includes(name));

describe('an open model is tried in the one Try side panel', () => {
  it('opens the side panel with its try-on form and its own words, and Escape closes it', async () => {
    state.mockResolvedValue(openState());
    const w = await page();
    await tab(w, 'Open models').trigger('click');
    await w.find('.stub-open-try').trigger('click');
    await flushPromises();
    const panel = w.find('#try-published');
    expect(panel.exists()).toBe(true);
    expect(panel.attributes('role')).toBe('dialog');
    expect(panel.classes()).toContain('try-side');
    expect(w.find('.try-backdrop').exists()).toBe(true);
    expect(w.find('#try-open').exists()).toBe(false);                                     // no second copy
    expect(state).toHaveBeenCalledWith(OPEN_ROW.key);
    expect(document.activeElement?.id).toBe('try-close');                                 // focus moves into it
    // Its words: the workspace's own model, charged by the second, the price from its state; no free tries.
    const words = w.find('[data-test="try-open-words"]').text();
    expect(words).toContain('fashn-vton-1.5 dresses the person in your photo in the garment you choose.');
    expect(words).toContain("Your workspace's own model, on a server started when it is needed.");
    expect(words).toContain('charged by the second it takes, $1.69 an hour of GPU.');
    expect(panel.text()).not.toMatch(/free try|Free:|AADML, which alone starts and stops it/);
    expect(panel.text()).toContain('Its server is ready. It stops by itself after 15 minutes without a call.');
    expect(panel.text()).toContain('Stop its server');
    // The try-on form of a ready-to-use try-on model: two photos, what the garment is, how it is photographed.
    expect(w.find('[data-test="gen-form"]').exists()).toBe(true);
    expect(w.find('[data-test="tryon-person"]').exists()).toBe(true);
    expect(w.find('[data-test="tryon-garment"]').exists()).toBe(true);
    expect(w.find('#gen-category').exists()).toBe(true);
    expect(w.find('[data-test="gen-go"]').text()).toContain('Try it on');
    expect(w.find('#gen-prompt').exists()).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(w.find('#try-published').exists()).toBe(false);
    expect(w.find('.try-backdrop').exists()).toBe(false);
  });

  it('follows the open model\'s task from its row while its state says none (on the person\'s machine)', async () => {
    // app_api._platform_state on a machine sends ``call`` but no ``media_task``: the row's task decides the form.
    state.mockResolvedValue(openState({ media_task: undefined, machine: { name: 'garage box', label: 'Runs on garage box', price_text: '$0.20 an hour' } }));
    const w = await page();
    await tab(w, 'Open models').trigger('click');
    await w.find('.stub-open-try').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="tryon-person"]').exists()).toBe(true);
    expect(w.find('#try-published').text()).toContain('Each try-on goes to garage box and is not kept.');
    await w.find('#try-close').trigger('click');
    expect(w.find('#try-published').exists()).toBe(false);
  });

  it('closes on the backdrop', async () => {
    state.mockResolvedValue(openState({ phase: 'idle', may: { start: true, stop: false } }));
    const w = await page();
    await tab(w, 'Open models').trigger('click');
    await w.find('.stub-open-try').trigger('click');
    await flushPromises();
    expect(w.find('#try-published').text()).toContain('Start its server');
    await w.find('.try-backdrop').trigger('click');
    expect(w.find('#try-published').exists()).toBe(false);
  });
});

describe('a ready-to-use model\'s Try is unchanged', () => {
  it('opens the same side panel with its hosted words and free tries', async () => {
    state.mockResolvedValue(readyState());
    const w = await page();
    await tab(w, 'Ready-to-use models').trigger('click');
    await flushPromises();
    await w.find('[data-test="ready-card-flux-small"]').findAll('button').find(b => b.text().includes('Try it')).trigger('click');
    await flushPromises();
    const panel = w.find('#try-published');
    expect(panel.exists()).toBe(true);
    expect(w.find('[data-test="try-open-words"]').exists()).toBe(false);
    expect(panel.text()).toContain('FLUX small makes an image from your words. It runs on AADML, which alone starts and stops it.');
    expect(panel.text()).toContain('Free: 20 of 20 tries left today');
    expect(w.find('#gen-prompt').exists()).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(w.find('#try-published').exists()).toBe(false);
  });
});
