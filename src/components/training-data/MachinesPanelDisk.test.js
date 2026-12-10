// @vitest-environment jsdom
// A machine paused for its disk on the Your machines page (ADM-1526): the row says it is paused and why; an Admin's
// Resume is offered only once the disk is below the line (the backend decides: `may_resume`), and a refusal is said on
// the row. A member sees the banner without the button.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import MachinesPanel from '../../../training-data/src/components/MachinesPanel.vue';

const api = vi.hoisted(() => ({ list: vi.fn(), resume: vi.fn() }));
vi.mock('../../../training-data/src/api/machines.js', async importOriginal => ({
  ...await importOriginal(), machinesApi: { list: api.list, resume: api.resume, rename: vi.fn(), remove: vi.fn(), add: vi.fn() },
}));

const TITAN = '00000000-0000-4000-8000-000000000009';
const disk = over => ({ used_percent: 96, free_gb: 20, total_gb: 500, warn: true, paused: true, paused_at: '2026-12-10T08:00:00Z', paused_percent: 96, may_resume: false, warn_percent: 90, pause_percent: 95, resume_below: 90, tools: true, tools_agent: '1.12.0', ...over });
const titan = over => ({ id: TITAN, name: '3198bb631340', machine_name: 'TITAN', label: 'TITAN (3198bb)', state: 'online', up_to_date: true, capabilities: {}, projects: [], jobs: 1, agent_version: '1.12.0', disk: disk(over) });
let listing; const wrappers = [];
const render = async () => { const w = mount(MachinesPanel, { attachTo: document.body, global: { stubs: { MachineAgentLog: true, MachineDiagnostics: true, MachineCleanup: true } } }); wrappers.push(w); await flushPromises(); return w; };
const resumeButton = w => w.findAll('button').find(b => b.attributes('aria-label') === 'Resume TITAN (3198bb)');

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', callback => callback());
  listing = { machines: [titan()], may_manage: true, available: true, firewall_hosts: [] };
  api.list.mockReset().mockImplementation(async () => ({ ...listing }));
  api.resume.mockReset();
});
afterEach(() => { wrappers.splice(0).forEach(w => w.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test('a paused machine says so, and Resume waits until the disk is below the line', async () => {
  const w = await render();
  const banner = w.get('.machine-disk');
  expect(banner.attributes('role')).toBe('alert');
  expect(banner.text()).toContain('Paused: its disk is 96% full (20 GB free of 500 GB)');
  expect(banner.text()).toContain('It takes no new work; what it runs now goes on.');
  expect(resumeButton(w).attributes('disabled')).toBeDefined();
});

test('below the line an Admin resumes it; a refusal is said on the row', async () => {
  listing = { ...listing, machines: [titan({ used_percent: 85, warn: false, may_resume: true })] };
  api.resume.mockRejectedValueOnce(new Error("TITAN (3198bb)'s disk is 91% full. Free disk until it is below 90%, then resume it."));
  const w = await render();
  await resumeButton(w).trigger('click');
  await flushPromises();
  expect(w.get('.machine-disk').text()).toContain("TITAN (3198bb)'s disk is 91% full.");
  api.resume.mockResolvedValueOnce({ machine: titan({ paused: false }) });
  listing = { ...listing, machines: [titan({ used_percent: 85, warn: false, paused: false })] };
  await resumeButton(w).trigger('click');
  await flushPromises();
  expect(api.resume).toHaveBeenLastCalledWith(TITAN);
  expect(w.find('.machine-disk').exists()).toBe(false);
});

test('a member sees the banner without Resume; 90% warns without pausing', async () => {
  listing = { ...listing, may_manage: false };
  let w = await render();
  expect(w.get('.machine-disk').text()).toContain('Paused');
  expect(resumeButton(w)).toBeFalsy();
  listing = { machines: [titan({ used_percent: 91, paused: false })], may_manage: true, available: true, firewall_hosts: [] };
  w = await render();
  const banners = w.findAll('.machine-disk');
  const warn = banners[banners.length - 1];
  expect(warn.attributes('role')).toBe('status');
  expect(warn.text()).toContain('Its disk is 91% full');
  expect(warn.text()).toContain('At 95% it pauses');
});
