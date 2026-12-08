// @vitest-environment jsdom
// Pause and draw (BoxDrawer.vue; LiveView.vue, ADM-843 items 11-14) and adding Verkada cameras (VerkadaAdd.vue, item 24).
import { mount, flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

const api = { verkadaCameras: vi.fn(), add: vi.fn() };
vi.mock('../../../training-data/src/api/streaming.js', async (real) => ({
  ...(await real()), videoSources: { verkadaCameras: (...a) => api.verkadaCameras(...a), add: (...a) => api.add(...a) },
}));
import BoxDrawer from '../../../training-data/src/components/BoxDrawer.vue';
import VerkadaAdd from '../../../training-data/src/components/VerkadaAdd.vue';

function stage(w) {
  const el = w.find('.bd-stage').element;
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 });
  // jsdom has no PointerEvent: a MouseEvent of the same name carries clientX/clientY to the handlers.
  return { trigger: async (name, init = {}) => { el.dispatchEvent(new MouseEvent(name, { bubbles: true, ...init })); await w.vm.$nextTick(); } };
}

describe('BoxDrawer', () => {
  it('draws a box as fractions of the picture and lets it be named and removed', async () => {
    const w = mount(BoxDrawer, { props: { src: 'blob:x', modelValue: [] } });
    const s = stage(w);
    await s.trigger('pointerdown', { clientX: 20, clientY: 10, button: 0 });
    await s.trigger('pointermove', { clientX: 120, clientY: 60 });
    await s.trigger('pointerup');
    const [boxes] = w.emitted('update:modelValue').at(-1);
    expect(boxes).toEqual([{ box: [0.1, 0.1, 0.6, 0.6], name: '' }]);
    await w.setProps({ modelValue: boxes });
    await w.find('input').setValue('forklift');
    expect(w.emitted('update:modelValue').at(-1)[0][0].name).toBe('forklift');
    await w.find('.bd-remove').trigger('click');
    expect(w.emitted('update:modelValue').at(-1)[0]).toEqual([]);
  });

  it('ignores a click without a drag and stops at the most boxes', async () => {
    const full = Array.from({ length: 2 }, () => ({ box: [0.1, 0.1, 0.2, 0.2], name: 'a' }));
    const w = mount(BoxDrawer, { props: { src: 'blob:x', modelValue: full, max: 2 } });
    const s = stage(w);
    await s.trigger('pointerdown', { clientX: 20, clientY: 10, button: 0 });
    await s.trigger('pointerup');
    expect(w.emitted('update:modelValue')).toBeUndefined();
    expect(w.text()).toContain('At most 2 boxes');
  });
});

describe('VerkadaAdd', () => {
  it('finds the organisation\'s cameras, adds the ticked ones with consent and forgets the key', async () => {
    api.verkadaCameras.mockResolvedValue({ cameras: [{ camera_id: 'c1', name: 'Lobby', site: 'HQ' }, { camera_id: 'c2', name: 'Dock' }] });
    api.add.mockResolvedValue({ source: { id: 9, name: 'Lobby' } });
    const w = mount(VerkadaAdd, { props: { projects: [] } });
    await w.find('#vk-region').setValue('eu');
    await w.find('#vk-org').setValue('11111111-2222');
    await w.find('#vk-key').setValue('vkd_' + 'k'.repeat(30));
    await w.find('form').trigger('submit');
    await flushPromises();
    expect(api.verkadaCameras).toHaveBeenCalledWith({ region: 'eu', org_id: '11111111-2222', api_key: 'vkd_' + 'k'.repeat(30) });
    const boxes = w.findAll('input[type="checkbox"]');
    await boxes[0].setValue(true);
    const addButton = w.findAll('button').find(b => b.text().startsWith('Add'));
    expect(addButton.attributes('disabled')).toBeDefined();          // the consent first
    await boxes.at(-1).setValue(true);
    await addButton.trigger('click');
    await flushPromises();
    expect(api.add).toHaveBeenCalledWith(expect.objectContaining({ kind: 'verkada', region: 'eu', camera_id: 'c1', consent: true }));
    expect(w.emitted('added')).toHaveLength(1);
    expect(w.find('#vk-key').element.value).toBe('');                 // the form forgets the key
  });
});
