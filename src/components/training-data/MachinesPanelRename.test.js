// @vitest-environment jsdom
// A machine's name on the Your machines page (owner, 2026-11-30): each machine is shown by the server's label
// ("TITAN (3198bb)"), and an Admin names or renames it in the app's own dialog (never a native prompt), through
// PATCH workspace/machines/<id>/ (machines_api.machine_detail); a refusal is said beside the field.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import MachinesPanel from '../../../training-data/src/components/MachinesPanel.vue';

const api = vi.hoisted(() => ({ list: vi.fn(), rename: vi.fn(), remove: vi.fn() }));
vi.mock('../../../training-data/src/api/machines.js', async importOriginal => ({
  ...await importOriginal(), machinesApi: { list: api.list, rename: api.rename, remove: api.remove, add: vi.fn() },
}));

const TITAN = '00000000-0000-4000-8000-000000000009';
const UNNAMED = '00000000-0000-4000-8000-000000000007';
const titan = { id: TITAN, name: '3198bb631340', machine_name: 'TITAN', label: 'TITAN (3198bb)', state: 'online', up_to_date: true, capabilities: {}, projects: [], jobs: 0 };
const unnamed = { id: UNNAMED, name: '206ab9d6dd89', machine_name: '', label: '206ab9d6dd89', state: 'offline', up_to_date: true, capabilities: {}, projects: [], jobs: 0 };
let listing; const wrappers = [];
const render = async () => { const w = mount(MachinesPanel, { attachTo: document.body }); wrappers.push(w); await flushPromises(); return w; };
const button = (w, label) => w.findAll('button').find(b => (b.attributes('aria-label') || b.text().trim()) === label);

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function () { this.setAttribute('open', ''); });
  HTMLDialogElement.prototype.close = vi.fn(function () { this.removeAttribute('open'); });
  vi.stubGlobal('requestAnimationFrame', callback => callback());
  vi.spyOn(window, 'prompt').mockImplementation(() => { throw new Error('no native dialogs'); });
  listing = { machines: [{ ...titan }, { ...unnamed }], may_manage: true, available: true, firewall_hosts: [] };
  api.list.mockReset().mockImplementation(async () => ({ ...listing, machines: listing.machines.map(m => ({ ...m })) }));
  api.rename.mockReset();
});
afterEach(() => { wrappers.splice(0).forEach(w => w.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test('each machine is shown by its label, and an unnamed one by its id with "Name it"', async () => {
  const w = await render();
  expect(w.findAll('.machine-title strong').map(s => s.text())).toEqual(['TITAN (3198bb)', '206ab9d6dd89']);
  expect(w.text()).not.toContain('3198bb631340');
  expect(button(w, 'Rename TITAN (3198bb)').text()).toContain('Rename');
  expect(button(w, 'Rename 206ab9d6dd89').text()).toContain('Name it');
  expect(button(w, 'Remove TITAN (3198bb)')).toBeTruthy();
});

test('an Admin renames a machine in the dialog: the trimmed name is sent and the list shows the new label', async () => {
  const w = await render();
  await button(w, 'Rename 206ab9d6dd89').trigger('click'); await flushPromises();
  const dialog = w.find('dialog[open]');
  expect(dialog.text()).toContain('Rename 206ab9d6dd89');
  api.rename.mockImplementation(async (id, name) => ({ ...unnamed, machine_name: name, label: `${name} (206ab9)` }));
  listing.machines[1] = { ...unnamed, machine_name: 'GTX 1660', label: 'GTX 1660 (206ab9)' };
  await dialog.find('#machine-rename-input').setValue('  GTX 1660 ');
  await dialog.find('form').trigger('submit'); await flushPromises();
  expect(api.rename).toHaveBeenCalledWith(UNNAMED, 'GTX 1660');
  expect(w.find('dialog[open]').exists()).toBe(false);
  expect(w.findAll('.machine-title strong').map(s => s.text())).toEqual(['TITAN (3198bb)', 'GTX 1660 (206ab9)']);
  expect(w.find('[aria-live="polite"]').text()).toBe('206ab9d6dd89 is now called GTX 1660 (206ab9).');
  expect(window.prompt).not.toHaveBeenCalled();
});

test('an empty name is refused before sending, and a name the server refuses is said beside the field', async () => {
  const w = await render();
  await button(w, 'Rename TITAN (3198bb)').trigger('click'); await flushPromises();
  const input = w.find('#machine-rename-input');
  expect(input.element.value).toBe('TITAN');
  await input.setValue('  ');
  await w.find('dialog[open] form').trigger('submit'); await flushPromises();
  expect(api.rename).not.toHaveBeenCalled();
  expect(w.find('#machine-rename-help').text()).toContain('Give the machine a name');
  api.rename.mockRejectedValueOnce(Object.assign(new Error('GTX 1660 (206ab9) already has this name in the workspace. Choose another name.'), { serverCode: 'name_taken' }));
  await input.setValue('gtx 1660');
  await w.find('dialog[open] form').trigger('submit'); await flushPromises();
  expect(w.find('#machine-rename-help').text()).toBe('GTX 1660 (206ab9) already has this name in the workspace. Choose another name.');
  expect(input.attributes('aria-invalid')).toBe('true');
  expect(w.find('dialog[open]').exists()).toBe(true);
});

test('a person who is not an Admin sees the labels but no rename', async () => {
  listing.may_manage = false;
  const w = await render();
  expect(w.findAll('.machine-title strong').map(s => s.text())).toEqual(['TITAN (3198bb)', '206ab9d6dd89']);
  expect(w.findAll('button').some(b => (b.attributes('aria-label') || '').startsWith('Rename'))).toBe(false);
});
