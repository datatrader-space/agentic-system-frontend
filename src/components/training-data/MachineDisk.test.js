// @vitest-environment jsdom
// A machine's disk on the Your machines page (ADM-1526, agent 1.12.0; the owner 2026-12-10): a machine 90% full warns,
// one 95% full is PAUSED and an Admin resumes it below 90%; Disk space lists everything AADML keeps on it (models named
// and marked Ready, images, leftover containers, job folders), and each unused one has its own Remove, confirmed in the
// app's dialog first (never a native confirm); a model goes through `remove_files`, an image through `remove_unused`.
// A model is ONE row however many files it has (the backend's `model` key), removed with one Remove; what a removal took
// leaves the list at once, and no Remove is offered while the list is asked for again.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import MachineCleanup from '../../../training-data/src/components/MachineCleanup.vue';
import { diskBanner, diskToolsWhy, lastUsedWords, modelTitle, removalLine, machinesApi } from '../../../training-data/src/api/machines.js';

const GB = 1024 ** 3;
const MACHINE = '00000000-0000-4000-8000-000000000009';
const disk = (over = {}) => ({ used_percent: 50, free_gb: 250, total_gb: 500, warn: false, paused: false, paused_at: null, paused_percent: null, may_resume: false, warn_percent: 90, pause_percent: 95, resume_below: 90, tools: true, tools_agent: '1.12.0', ...over });
const machine = { id: MACHINE, name: '3198bb631340', label: 'TITAN (3198bb)', state: 'online', agent_version: '1.12.0', maintenance: true, maintenance_agent: '1.11.0', disk: disk() };
const SMOL = '1'.repeat(64);
const SEG = '2'.repeat(64);
const SMOL_TOKENIZER = '5'.repeat(64);
const listing = {
  disk: { total: 500 * GB, used: 480 * GB, free: 20 * GB, used_percent: 96 },
  models: [
    { kind: 'model', id: SMOL, model: 'a1b2c3d4e5f60718', name: 'SmolVLM-256M base', file: 'base/model.safetensors', size: 1 * GB, last_used: new Date(Date.now() - 3 * 86400000).toISOString(), in_use: false, ready: false },
    { kind: 'model', id: SEG, model: 'ffeeddccbbaa9988', name: 'Aadml-Vision-seg-A0', file: 'model.onnx', size: 2 * GB, last_used: new Date().toISOString(), in_use: false, ready: true },
    { kind: 'sam3', id: 'rev1', model: 'sam3', name: 'SAM 3', file: 'weights, revision rev1', size: 3 * GB, last_used: '', in_use: true, ready: true },
    { kind: 'model', id: SMOL_TOKENIZER, model: 'a1b2c3d4e5f60718', name: 'SmolVLM-256M base', file: 'base/tokenizer.json', size: 1 * GB, last_used: new Date(Date.now() - 5 * 86400000).toISOString(), in_use: false, ready: false },
  ],
  images: [
    { id: 'sha256:' + '2'.repeat(64), names: ['ghcr.io/o/aadml-hf-photo@sha256:' + 'b'.repeat(64)], size: 9 * GB, created: '2026-11-20T10:00:00+00:00', in_use: false, why: [], old_version: true },
    { id: 'sha256:' + '4'.repeat(64), names: ['ghcr.io/o/aadml-serve@sha256:' + 'd'.repeat(64)], size: 8 * GB, created: '', in_use: true, why: ['container aadml-try-292 (running) uses it'] },
  ],
  leftovers: [],
  folders: [{ kind: 'folder', id: 'job-abc', size: 5 * 1024 ** 2, last_used: '', in_use: false }],
};
const wrappers = [];
const render = props => { const w = mount(MachineCleanup, { props, attachTo: document.body }); wrappers.push(w); return w; };
const open = async w => { await w.get('button.clean-toggle').trigger('click'); await flushPromises(); };
const button = (w, label) => w.findAll('button').find(b => (b.attributes('aria-label') || b.text().trim()) === label);

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function () { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function () { this.open = false; });
  window.confirm = vi.fn(); window.alert = vi.fn();
  vi.spyOn(machinesApi, 'diagnose').mockResolvedValue({ request_id: 'r1', request: { id: 'r1', state: 'answered', answer: listing } });
  vi.spyOn(machinesApi, 'maintain').mockResolvedValue({ request_id: 'r2', request: { id: 'r2', state: 'pending', change: true } });
  vi.spyOn(machinesApi, 'diagnosis').mockResolvedValue({ request: { id: 'r2', state: 'answered', change: true, answer: {
    removed: { models: [{ id: SMOL, size: 1 * GB }, { id: SMOL_TOKENIZER, size: 1 * GB }], sam3: [], folders: [] }, kept: [], failed: [], bytes_freed: 2 * GB, bytes_measured: true } } });
});
afterEach(() => { wrappers.splice(0).forEach(w => w.unmount()); document.body.innerHTML = ''; vi.restoreAllMocks(); vi.useRealTimers(); });

test('a 1.12.0 agent lists the whole disk: models named and marked Ready, images, and job folders', async () => {
  const w = render({ machine });
  await open(w);
  expect(machinesApi.diagnose).toHaveBeenCalledWith(MACHINE, 'disk', {});
  const text = w.text();
  expect(text).toContain('Disk: 20 GB free of 500 GB, 96% full.');
  // One row per model: SmolVLM's two files are one row, its newest use shown; a one-file model shows its file.
  expect(w.findAll('.clean-list')[0].findAll('li').map(li => li.find('strong').text())).toEqual(['SAM 3', 'SmolVLM-256M base', 'Aadml-Vision-seg-A0']);
  expect(text).toContain('2 files · 2 GB · used 3 days ago');
  expect(text).toContain('model.onnx · 2 GB · used today');
  expect(text).toContain('Folders of finished jobs');
  expect(text).toContain('job-abc');
  expect(text).toContain('a model is removed only when you choose it here');
  expect(w.findAll('.badge').map(b => b.text())).toEqual(['Ready model', 'In use', 'Ready model', 'Unused', 'In use']);
  // Each unused one has its own Remove; one in use has none.
  expect(button(w, 'Remove SmolVLM-256M base from TITAN (3198bb)')).toBeTruthy();
  expect(button(w, 'Remove SAM 3 from TITAN (3198bb)')).toBeFalsy();
  expect(button(w, 'Remove aadml-hf-photo @ bbbbbbbbbbbb from TITAN (3198bb)')).toBeTruthy();
  expect(button(w, 'Remove aadml-serve @ dddddddddddd from TITAN (3198bb)')).toBeFalsy();
  expect(button(w, 'Remove the folder job-abc from TITAN (3198bb)')).toBeTruthy();
});

test('one Remove takes every file of a model, asked in the app dialog first, through remove_files', async () => {
  vi.useFakeTimers();
  const changed = vi.fn();
  const w = mount(MachineCleanup, { props: { machine, onChanged: changed }, attachTo: document.body }); wrappers.push(w);
  await open(w);
  await button(w, 'Remove SmolVLM-256M base from TITAN (3198bb)').trigger('click');
  await flushPromises();
  const dialog = w.get('dialog');
  expect(dialog.text()).toContain('Remove SmolVLM-256M base from TITAN (3198bb)?');
  expect(dialog.text()).toContain('SmolVLM-256M base (base/model.safetensors), 1 GB');
  expect(dialog.text()).toContain('SmolVLM-256M base (base/tokenizer.json), 1 GB');
  expect(dialog.text()).toContain('up to 2 GB freed');
  expect(dialog.text()).toContain('A model AADML needs again later is downloaded again.');
  expect(dialog.text()).not.toContain('Ready model hosted');
  expect(machinesApi.maintain).not.toHaveBeenCalled();
  // The list is asked for again after the removal; it has not answered yet.
  machinesApi.diagnose.mockReturnValue(new Promise(() => {}));
  await dialog.findAll('button').find(b => b.text() === 'Remove 2').trigger('click');
  await vi.advanceTimersByTimeAsync(2000);
  await flushPromises();
  expect(machinesApi.maintain).toHaveBeenCalledWith(MACHINE, 'remove_files', { models: [SMOL, SMOL_TOKENIZER], sam3: [], folders: [] });
  expect(w.text()).toContain('Removed 2 model files, 2 GB freed.');
  // Named by the model, not by a hash.
  expect(w.text()).toContain('Removed SmolVLM-256M base (base/tokenizer.json) (1 GB)');
  // What went left the list at once, and no Remove is offered until the list answers again.
  expect(button(w, 'Remove SmolVLM-256M base from TITAN (3198bb)')).toBeFalsy();
  expect(button(w, 'Remove Aadml-Vision-seg-A0 from TITAN (3198bb)').attributes('disabled')).toBeDefined();
  expect(button(w, 'Remove the folder job-abc from TITAN (3198bb)').attributes('disabled')).toBeDefined();
  expect(changed).toHaveBeenCalled();
  expect(window.confirm).not.toHaveBeenCalled();
});

test('a file no job named is a row of its own, and a removal that took nothing says so', async () => {
  const unnamed = { kind: 'model', id: 'abcdef1234567890'.padEnd(64, '0'), model: '', name: '', file: '', size: GB, last_used: '', in_use: false, ready: false };
  machinesApi.diagnose.mockResolvedValue({ request_id: 'r1', request: { id: 'r1', state: 'answered', answer: { ...listing, models: [unnamed, { ...unnamed, id: '9'.repeat(64) }] } } });
  const w = render({ machine });
  await open(w);
  expect(w.findAll('.clean-list')[0].findAll('li')).toHaveLength(2);
  expect(w.text()).toContain('Model file abcdef123456');
  expect(removalLine({ removed: { models: [], sam3: [], folders: [] }, failed: [], bytes_freed: 0 })).toBe('Nothing was removed: it was already gone from the machine, or in use when the machine ran the removal.');
  expect(removalLine({ removed: { images: [], containers: [] }, failed: [{ id: 'x' }], bytes_freed: 0 })).toBe('Nothing was removed; 1 could not be removed and the reason is shown for each.');
});

test('a Ready model warns that its next start downloads it again; Cancel removes nothing', async () => {
  const w = render({ machine });
  await open(w);
  await button(w, 'Remove Aadml-Vision-seg-A0 from TITAN (3198bb)').trigger('click');
  await flushPromises();
  expect(w.get('dialog').text()).toContain('This is a Ready model hosted on this machine. Its next start downloads it again');
  await w.get('dialog').findAll('button').find(b => b.text() === 'Cancel').trigger('click');
  await flushPromises();
  expect(machinesApi.maintain).not.toHaveBeenCalled();
});

test('one image and one folder go through their own change', async () => {
  vi.useFakeTimers();
  const w = render({ machine });
  await open(w);
  await button(w, 'Remove aadml-hf-photo @ bbbbbbbbbbbb from TITAN (3198bb)').trigger('click');
  await flushPromises();
  await w.get('dialog').findAll('button').find(b => b.text() === 'Remove 1').trigger('click');
  await vi.advanceTimersByTimeAsync(2000);
  await flushPromises();
  expect(machinesApi.maintain).toHaveBeenLastCalledWith(MACHINE, 'remove_unused', { images: ['sha256:' + '2'.repeat(64)], containers: [] });
  await button(w, 'Remove the folder job-abc from TITAN (3198bb)').trigger('click');
  await flushPromises();
  await w.get('dialog').findAll('button').find(b => b.text() === 'Remove 1').trigger('click');
  await vi.advanceTimersByTimeAsync(2000);
  await flushPromises();
  expect(machinesApi.maintain).toHaveBeenLastCalledWith(MACHINE, 'remove_files', { models: [], sam3: [], folders: ['job-abc'] });
});

test('an older agent still lists its images only', async () => {
  const old = { ...machine, agent_version: '1.11.0', disk: disk({ tools: false }) };
  const w = render({ machine: old });
  await open(w);
  expect(machinesApi.diagnose).toHaveBeenCalledWith(MACHINE, 'images', {});
  expect(diskToolsWhy(old)).toBe('Listing the model files on the disk needs agent 1.12.0. TITAN (3198bb) runs 1.11.0; it updates itself when it is idle.');
});

test('the banner warns at 90%, says paused at 95% and when Resume is possible', () => {
  expect(diskBanner(machine)).toBeNull();
  expect(diskBanner({ ...machine, disk: disk({ used_percent: 91.4, warn: true, free_gb: 43 }) })).toEqual({
    tone: 'warn', title: 'Its disk is 91% full (43 GB free of 500 GB)', text: 'At 95% it pauses and takes no new work. Free disk under Disk space.' });
  const paused = diskBanner({ ...machine, disk: disk({ used_percent: 96, warn: true, paused: true, free_gb: 20 }) });
  expect(paused.tone).toBe('paused');
  expect(paused.title).toBe('Paused: its disk is 96% full (20 GB free of 500 GB)');
  expect(paused.text).toContain('Free disk under Disk space until it is below 90%, then resume it.');
  const ready = diskBanner({ ...machine, disk: disk({ used_percent: 80, paused: true, may_resume: true }) });
  expect(ready.text).toContain('press Resume');
});

test('words: a model with no name, when it was used, and a mixed removal', () => {
  expect(modelTitle({ kind: 'model', id: 'abcdef1234567890' })).toBe('Model file abcdef123456');
  expect(modelTitle({ kind: 'sam3', id: 'rev1' })).toBe('SAM 3');
  const now = Date.parse('2026-12-10T12:00:00Z');
  expect(lastUsedWords('2026-12-10T08:00:00Z', now)).toBe('used today');
  expect(lastUsedWords('2026-12-09T08:00:00Z', now)).toBe('used yesterday');
  expect(lastUsedWords('', now)).toBe('');
  expect(removalLine({ removed: { models: [{}], sam3: [{}], folders: [{}] }, bytes_freed: 3 * GB })).toBe('Removed 2 model files and 1 job folder, 3 GB freed.');
  expect(removalLine({ removed: { images: [{}], containers: [{}] }, bytes_freed: 9 * GB })).toBe('Removed 1 image and 1 leftover container, 9 GB freed.');
});
