// @vitest-environment jsdom
// Machine maintenance on the Your machines page (agent 1.9.12): the list of AADML's images, the confirm dialog in the
// app's own design (never a native confirm), the removal through `maintain`, and its result.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import MachineCleanup from '../../../training-data/src/components/MachineCleanup.vue';
import { machinesApi } from '../../../training-data/src/api/machines.js';

const GB = 1024 ** 3;
const MACHINE = '00000000-0000-4000-8000-000000000009';
const machine = { id: MACHINE, name: 'machine 9', state: 'online', agent_version: '1.9.12', maintenance: true, maintenance_agent: '1.9.12' };
const listing = {
  namespace: 'ghcr.io/o/',
  images: [
    { id: 'sha256:' + '2'.repeat(64), names: ['ghcr.io/o/aadml-hf-photo@sha256:' + 'b'.repeat(64)], size: 9 * GB, created: '2026-11-20T10:00:00+00:00', in_use: false, why: [] },
    { id: 'sha256:' + '4'.repeat(64), names: ['ghcr.io/o/aadml-serve@sha256:' + 'd'.repeat(64)], size: 8 * GB, created: '', in_use: true, why: ['container aadml-try-292 (running) uses it'] },
  ],
  leftovers: [{ id: 'b'.repeat(64), name: 'aadml-platform-333', kind: 'platform', job: '333', state: 'exited', status: 'Exited (1)' }],
  would_remove: { images: ['sha256:' + '2'.repeat(64)], containers: ['b'.repeat(64)], bytes: 9 * GB },
};
const removed = {
  removed: { images: [{ id: 'sha256:' + '2'.repeat(64), names: listing.images[0].names, size: 9 * GB }], containers: [listing.leftovers[0]] },
  kept: [{ id: 'sha256:' + '4'.repeat(64), names: listing.images[1].names, why: 'container aadml-try-292 (running) uses it' }],
  failed: [], bytes_freed: 9 * GB, bytes_measured: true,
};
const wrappers = [];
const render = props => { const w = mount(MachineCleanup, { props, attachTo: document.body }); wrappers.push(w); return w; };

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function () { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function () { this.open = false; });
  window.confirm = vi.fn(); window.alert = vi.fn();
  vi.spyOn(machinesApi, 'diagnose').mockResolvedValue({ request_id: 'r1', request: { id: 'r1', state: 'answered', answer: listing } });
  vi.spyOn(machinesApi, 'maintain').mockResolvedValue({ request_id: 'r2', request: { id: 'r2', state: 'pending', change: true } });
  vi.spyOn(machinesApi, 'diagnosis').mockResolvedValue({ request: { id: 'r2', state: 'answered', change: true, answer: removed } });
});
afterEach(() => { wrappers.splice(0).forEach(w => w.unmount()); vi.restoreAllMocks(); vi.useRealTimers(); });

test('the fold lists the AADML images with what uses them and the leftovers', async () => {
  const w = render({ machine });
  await w.get('button.clean-toggle').trigger('click');
  await flushPromises();
  expect(machinesApi.diagnose).toHaveBeenCalledWith(MACHINE, 'images', {});
  const text = w.text();
  expect(text).toContain('2 AADML images, 17 GB.');
  expect(text).toContain('1 unused (up to 9 GB), 1 leftover container.');
  expect(text).toContain('aadml-hf-photo @ bbbbbbbbbbbb');
  expect(text).toContain('container aadml-try-292 (running) uses it');
  expect(text).toContain('aadml-platform-333');
  expect(w.findAll('.badge').map(b => b.text())).toEqual(['Unused', 'In use', 'Leftover']);
});

test('remove asks in the app dialog with what goes, then removes through maintain and shows the result', async () => {
  vi.useFakeTimers();
  const w = render({ machine });
  await w.get('button.clean-toggle').trigger('click');
  await flushPromises();
  const removeButton = w.findAll('button').find(b => b.text().includes('Remove unused'));
  await removeButton.trigger('click');
  await flushPromises();
  const dialog = w.get('dialog');
  expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
  expect(dialog.text()).toContain('Remove unused images from machine 9?');
  expect(dialog.text()).toContain('up to 9 GB freed');
  expect(dialog.text()).toContain('aadml-hf-photo @ bbbbbbbbbbbb, 9 GB');
  expect(dialog.text()).toContain('Leftover container aadml-platform-333');
  expect(dialog.text()).not.toContain('aadml-serve');                 // the image in use is never offered
  expect(machinesApi.maintain).not.toHaveBeenCalled();                // nothing before the confirm
  const go = dialog.findAll('button').find(b => b.text() === 'Remove 2');
  await go.trigger('click');
  await vi.advanceTimersByTimeAsync(2000);
  await flushPromises();
  expect(machinesApi.maintain).toHaveBeenCalledWith(MACHINE, 'remove_unused', { images: ['sha256:' + '2'.repeat(64)], containers: ['b'.repeat(64)] });
  expect(machinesApi.diagnosis).toHaveBeenCalledWith(MACHINE, 'r2');
  expect(w.text()).toContain('Removed 1 image and 1 leftover container, 9 GB freed.');
  expect(w.text()).toContain('Kept (1) and why');
  expect(window.confirm).not.toHaveBeenCalled();
  expect(window.alert).not.toHaveBeenCalled();
});

test('cancel removes nothing', async () => {
  const w = render({ machine });
  await w.get('button.clean-toggle').trigger('click');
  await flushPromises();
  await w.findAll('button').find(b => b.text().includes('Remove unused')).trigger('click');
  await w.get('dialog').findAll('button').find(b => b.text() === 'Cancel').trigger('click');
  await flushPromises();
  expect(machinesApi.maintain).not.toHaveBeenCalled();
});

test('an older agent is not asked and the page says it updates itself first', async () => {
  const w = render({ machine: { ...machine, agent_version: '1.9.11', maintenance: false } });
  await w.get('button.clean-toggle').trigger('click');
  await flushPromises();
  expect(machinesApi.diagnose).not.toHaveBeenCalled();
  expect(w.text()).toContain('Removing unused images needs agent 1.9.12. machine 9 runs 1.9.11; it updates itself first, when it is idle.');
});
