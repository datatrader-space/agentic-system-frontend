// @vitest-environment jsdom
// The workspace's camera event list (ADM-1448 Phase 2; backend camera_event_types_api.py), on the Camera events page:
// the standard events, the workspace's own (added, renamed, described and deleted by a camera manager, delete confirmed
// first) and the names its workflows use. The server's refusals (409 exists, 409 in_use) are shown in its own words; a
// person who may not change the list sees it without the controls.
import { mount, flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ list: vi.fn(), add: vi.fn(), change: vi.fn(), remove: vi.fn() }));
vi.mock('../../../training-data/src/api/streaming.js', async (real) => {
  const actual = await real();
  return { ...actual, cameraEventTypes: calls,
    cameraEvents: { search: vi.fn(async () => ({ events: [], page: 1, pages: 1 })), similar: vi.fn(), timeline: vi.fn(async () => null) } };
});
import { ApiError } from '../../../training-data/src/api/client.js';
import CameraEventList from '../../../training-data/src/components/CameraEventList.vue';
import CameraEvents from '../../../training-data/src/components/CameraEvents.vue';
const DOCK_WATCH = '00000000-0000-4000-8000-000000000003';
const AISLE_WATCH = '00000000-0000-4000-8000-000000000002';

const custom = (id, name, description = '', used_by = []) => ({ id, name, description, kind: 'custom', used_by });
function page({ change = true, events = [] } = {}) {
  return {
    events: [
      { id: null, name: 'intrusion', description: 'Someone or something entered a zone it should not be in.', kind: 'standard', used_by: [] },
      ...events,
      { id: null, name: 'pallet down', description: '', kind: 'in_use', used_by: [{ workflow: { id: DOCK_WATCH, name: 'Dock watch' }, step: 'ev', as: 'raise' }] },
    ],
    limits: { name: 60, description: 300 }, may: { change },
  };
}
const STUBS = { UiDialog: { props: ['open', 'title'], template: '<div v-if="open" class="dlg" :data-title="title"><slot/></div>' } };
async function open() {
  const w = mount(CameraEventList, { attachTo: document.body, global: { stubs: STUBS } });
  await flushPromises();
  return w;
}

describe('the camera event list', () => {
  beforeEach(() => { for (const f of Object.values(calls)) f.mockReset(); document.body.innerHTML = ''; });

  it('lists the standard events, the workspace\'s own and the names its workflows use', async () => {
    calls.list.mockResolvedValue(page({ events: [custom('u1', 'forklift in aisle', 'A forklift drove into a walking aisle.', [{ workflow: { id: AISLE_WATCH, name: 'Aisle watch' }, step: 'e', as: 'raise' }])] }));
    const w = await open();
    expect(w.text()).toContain('intrusion');
    expect(w.find('[data-test="cel-custom-forklift in aisle"]').text()).toContain('A forklift drove into a walking aisle.');
    expect(w.find('[data-test="cel-custom-forklift in aisle"]').text()).toContain('Raised by Aisle watch');
    expect(w.text()).toContain('pallet down');
    expect(w.text()).toContain('Raised by Dock watch');
  });

  it('adds an event with its description and shows the list the server answers', async () => {
    calls.list.mockResolvedValue(page());
    calls.add.mockResolvedValue({ ...page({ events: [custom('u2', 'bag at the gate', 'A bag left.')] }), said: 'The event "bag at the gate" is added.' });
    const w = await open();
    await w.find('[data-test="cel-new-name"]').setValue('  bag at the gate ');
    await w.find('[data-test="cel-new-desc"]').setValue('A bag left.');
    await w.find('form.cel-add').trigger('submit');
    await flushPromises();
    expect(calls.add).toHaveBeenCalledWith({ name: 'bag at the gate', description: 'A bag left.' });
    expect(w.text()).toContain('The event "bag at the gate" is added.');
    expect(w.find('[data-test="cel-custom-bag at the gate"]').exists()).toBe(true);
    expect(w.find('[data-test="cel-new-name"]').element.value).toBe('');
  });

  it('a name taken is refused in the server\'s words (409 exists)', async () => {
    calls.list.mockResolvedValue(page());
    calls.add.mockRejectedValue(new ApiError(409, 'server', '"intrusion" is a standard event already: pick it from the list.', 'name'));
    const w = await open();
    await w.find('[data-test="cel-new-name"]').setValue('Intrusion');
    await w.find('form.cel-add').trigger('submit');
    await flushPromises();
    expect(w.find('[data-test="cel-error"]').text()).toBe('"intrusion" is a standard event already: pick it from the list.');
  });

  it('renames and describes one of the workspace\'s events, sending only what changed', async () => {
    calls.list.mockResolvedValue(page({ events: [custom('u1', 'forklift in aisle', 'Old words')] }));
    calls.change.mockResolvedValue({ ...page({ events: [custom('u1', 'forklift in aisle', 'New words')] }), said: 'The event "forklift in aisle" is changed.' });
    const w = await open();
    await w.get('button[aria-label="Edit forklift in aisle"]').trigger('click');
    const inputs = w.findAll('form.cel-edit input');
    await inputs[1].setValue('New words');
    await w.find('form.cel-edit').trigger('submit');
    await flushPromises();
    expect(calls.change).toHaveBeenCalledWith('u1', { description: 'New words' });
    expect(w.text()).toContain('New words');
    expect(w.find('form.cel-edit').exists()).toBe(false);
  });

  it('deletes only after the confirmation, and shows a 409 in_use refusal in the server\'s words', async () => {
    calls.list.mockResolvedValue(page({ events: [custom('u1', 'forklift in aisle')] }));
    calls.remove.mockRejectedValueOnce(new ApiError(409, 'server', '"forklift in aisle" is raised by the published workflows "Aisle watch": change their Raise event steps first.'));
    const w = await open();
    await w.get('button[aria-label="Delete forklift in aisle"]').trigger('click');
    expect(calls.remove).not.toHaveBeenCalled();
    expect(w.find('.dlg').attributes('data-title')).toBe('Delete this event?');
    await w.get('[data-test="cel-confirm-delete"]').trigger('click');
    await flushPromises();
    expect(calls.remove).toHaveBeenCalledWith('u1');
    expect(w.find('.dlg').text()).toContain('is raised by the published workflows "Aisle watch"');
    calls.remove.mockResolvedValueOnce({ ...page(), said: 'The event "forklift in aisle" is deleted.' });
    await w.get('[data-test="cel-confirm-delete"]').trigger('click');
    await flushPromises();
    expect(w.find('.dlg').exists()).toBe(false);
    expect(w.text()).toContain('The event "forklift in aisle" is deleted.');
    expect(w.find('[data-test="cel-custom-forklift in aisle"]').exists()).toBe(false);
  });

  it('is read only for a person who may not change it', async () => {
    calls.list.mockResolvedValue(page({ change: false, events: [custom('u1', 'forklift in aisle')] }));
    const w = await open();
    expect(w.find('[data-test="cel-readonly"]').exists()).toBe(true);
    expect(w.find('form.cel-add').exists()).toBe(false);
    expect(w.find('button[aria-label="Edit forklift in aisle"]').exists()).toBe(false);
    expect(w.find('button[aria-label="Delete forklift in aisle"]').exists()).toBe(false);
  });

  it('opens from the Camera events page', async () => {
    calls.list.mockResolvedValue(page());
    const w = mount(CameraEvents, { global: { stubs: { CameraEventList: { template: '<div class="cel-stub"/>' } } } });
    expect(w.find('.cel-stub').exists()).toBe(false);
    const toggle = w.get('[data-test="ce-event-list"]');
    expect(toggle.attributes('aria-expanded')).toBe('false');
    await toggle.trigger('click');
    expect(w.find('.cel-stub').exists()).toBe(true);
    expect(toggle.attributes('aria-expanded')).toBe('true');
    w.unmount();
  });
});
