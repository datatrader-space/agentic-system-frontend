// @vitest-environment jsdom
// "Where it runs": ONE dropdown, the same on every page (owner, 2026-11-30: "first selection connected machine and
// runpod"; "use machine to run model not runpod"). The person's machines come first, each its own option with its own
// words (it can run this now and its fee, or why not, then not choosable); then RunPod: Auto, then every GPU; then CPU.
// A machine of the person's that can run it is chosen first, else Auto. Live, 2026-11-30: the Try panel of FASHN VTON
// showed one "Your machine" line with the first machine's reason, of three connected.
import { mount, flushPromises } from '@vue/test-utils';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import MachinePicker from '../../../training-data/src/components/MachinePicker.vue';

const GPU = { key: 'gpu:a', kind: 'gpu', gpu_name: 'PRO 6000 MIG 24GB', memory_gb: 24, data_center: 'US-WA-1', soc2: true,
  usd_per_hour: '0.90', usd_per_second: '0.000250', files_here: true, stock_text: 'Few free' };
const CPU = { key: 'cpu:a', kind: 'cpu', gpu_name: '8 vCPU', memory_gb: 32, data_center: 'EU-RO-1', soc2: false,
  usd_per_hour: '0.24', usd_per_second: '0.000067', files_here: false, stock_text: 'In stock' };
const MINE = { key: 'machine:7', kind: 'own_machine', machine_id: 7, name: '3198bb631340', label: 'GTX 1660 (3198bb)', specs: 'GTX 1660, 6 GB',
  device: 'gpu', gpu_name: 'NVIDIA GeForce RTX 3070', memory_gb: 8, stock_text: 'Online', free: false, fits: true,
  why_not: '', price_text: '$0.10 an hour, on your machine', usd_per_hour: '0.10', usd_per_second: '0.000028' };
const BUSY = { ...MINE, key: 'machine:9', machine_id: 9, name: '206ab9d6dd89', label: 'TITAN (206ab9)', specs: 'TITAN RTX, 24 GB',
  fits: false, why_not: 'This needs about 8 GB of free GPU memory; TITAN (206ab9) has 5.4 GB free now (24 GB in all).' };
const OFF = { ...MINE, key: 'machine:8', machine_id: 8, name: 'e1f0c2a9b7d4', label: 'RTX 3070 (e1f0c2)', specs: 'RTX 3070, 8 GB',
  fits: false, why_not: 'RTX 3070 (e1f0c2) is not online.' };

async function picker(machines, extra = {}, props = {}) {
  const wrapper = mount(MachinePicker, { props: { load: async () => ({ machines, note: '', ...extra }), modelValue: '', ...props } });
  await flushPromises();
  return wrapper;
}
const select = w => w.find('select.machine-select');
const groups = w => select(w).findAll('optgroup').map(g => g.attributes('label'));
const group = (w, label) => select(w).findAll('optgroup').find(g => g.attributes('label') === label);
const option = (w, value) => select(w).findAll('option').find(o => o.attributes('value') === value);
const last = w => w.emitted('update:modelValue').at(-1);

describe('Where it runs: your machines first, then RunPod, then CPU', () => {
  it('lists every one of your machines, each with its own words, before RunPod and CPU', async () => {
    const wrapper = await picker([GPU, CPU, BUSY, MINE, OFF]);
    expect(groups(wrapper)).toEqual(['Your machines', 'RunPod', 'CPU']);
    const mine = group(wrapper, 'Your machines').findAll('option');
    expect(mine.map(o => o.attributes('value'))).toEqual(['machine:9', 'machine:7', 'machine:8']);   // all three
    expect(option(wrapper, 'machine:7').text()).toBe('GTX 1660 (3198bb) · GTX 1660, 6 GB: can run it now, $0.10 an hour, on your machine');
    expect(option(wrapper, 'machine:7').attributes('disabled')).toBeUndefined();
    expect(option(wrapper, 'machine:9').text()).toContain('TITAN (206ab9) · TITAN RTX, 24 GB: This needs about 8 GB of free GPU memory');
    expect(option(wrapper, 'machine:9').attributes('disabled')).toBeDefined();
    expect(option(wrapper, 'machine:8').text()).toContain('is not online');
    const runpod = group(wrapper, 'RunPod').findAll('option');
    expect(runpod[0].text()).toBe('Auto: the cheapest free now, you approve it');
    expect(runpod[1].text()).toBe('PRO 6000 MIG 24GB, 24 GB, US-WA-1 (SOC 2), $0.90 an hour · Few free');
    expect(group(wrapper, 'CPU').findAll('option').map(o => o.attributes('value'))).toEqual(['cpu:a']);
  });

  it('chooses the machine of yours that can run it, before RunPod', async () => {
    const wrapper = await picker([GPU, BUSY, MINE]);
    expect(last(wrapper)).toEqual(['machine:7']);
    await wrapper.setProps({ modelValue: 'machine:7' });
    expect(select(wrapper).element.value).toBe('machine:7');
    expect(wrapper.text()).toContain('$0.10 an hour, on your machine, charged by the second');
    expect(wrapper.text()).toContain('nothing moves to RunPod');
  });

  it('with none of yours able to run it: Auto is chosen, and each machine says why', async () => {
    const wrapper = await picker([GPU, BUSY, OFF]);
    expect(last(wrapper)).toEqual(['gpu:a']);                                    // Auto's find, where the files are
    expect(select(wrapper).element.value).toBe('__auto');
    const why = wrapper.find('.machine-own-why').findAll('li').map(li => li.text());
    expect(why).toEqual([`TITAN (206ab9): ${BUSY.why_not}`, `RTX 3070 (e1f0c2): ${OFF.why_not}`]);
  });

  it('a machine that cannot run it is never chosen; a GPU and Auto may be', async () => {
    const wrapper = await picker([GPU, BUSY, MINE]);
    await select(wrapper).setValue('machine:9');
    expect(last(wrapper)).toEqual(['machine:7']);
    await select(wrapper).setValue('gpu:a');
    expect(last(wrapper)).toEqual(['gpu:a']);
    await select(wrapper).setValue('__auto');
    expect(last(wrapper)).toEqual(['gpu:a']);
    expect(wrapper.text()).toContain('it starts only when you approve it');
  });

  it('with no machine of yours connected, says so in its group', async () => {
    const wrapper = await picker([GPU]);
    const none = group(wrapper, 'Your machines').findAll('option');
    expect(none.map(o => [o.text(), o.attributes('disabled') !== undefined])).toEqual([['None connected for this model', true]]);
  });

  it('a model that needs a GPU: the CPU group says so and offers nothing', async () => {
    const wrapper = await picker([GPU], { gpu_only: 'SAM 3 runs on a GPU only.' });
    const cpu = group(wrapper, 'CPU').findAll('option');
    expect(cpu.map(o => o.text())).toEqual(['CPU: this model needs a GPU']);
    expect(cpu[0].attributes('disabled')).toBeDefined();
    const train = await picker([GPU], { gpu_only: 'x', cpu_text: 'rented machines train on a GPU; your own machine may train on its CPU' });
    expect(group(train, 'CPU').find('option').text()).toBe('CPU: rented machines train on a GPU; your own machine may train on its CPU');
  });

  it('Auto at Start shows the machine it found for approval; your machine starts at once', async () => {
    const auto = await picker([GPU, BUSY]);
    const run = vi.fn();
    await auto.vm.confirm(run);
    await flushPromises();
    expect(run).not.toHaveBeenCalled();
    expect(auto.text()).toContain('Auto found a machine');
    await auto.findAll('button').find(b => b.text() === 'Use this machine').trigger('click');
    expect(run).toHaveBeenCalledOnce();
    const mine = await picker([GPU, MINE]);
    const go = vi.fn();
    await mine.vm.confirm(go);
    expect(go).toHaveBeenCalledOnce();
  });

  it("the rented machines' note is not said of your machine", async () => {
    const NOTE = 'Machines that can hold this model and are free now; each says whether its data center is SOC 2 Type II.';
    const wrapper = await picker([MINE, GPU], { note: NOTE });
    await wrapper.setProps({ modelValue: 'machine:7' });                       // the page's v-model takes the choice
    expect(wrapper.find('.machine-note').text()).not.toContain('SOC 2');
    await select(wrapper).setValue('gpu:a');
    await wrapper.setProps({ modelValue: 'gpu:a' });
    expect(wrapper.find('.machine-note').text()).toContain('SOC 2 Type II');
  });
});

// Owner, 2026-11-30: "select the server resource same everywhere". Every page that asks where something runs or trains
// uses this one component: no page builds a dropdown of machines of its own.
describe('one picker on every page', () => {
  const dir = join(__dirname, '../../../training-data/src/components');
  const pages = readdirSync(dir).filter(name => name.endsWith('.vue') && name !== 'MachinePicker.vue');
  const source = name => readFileSync(join(dir, name), 'utf-8');

  it.each(['WorkspaceModels.vue', 'TestPage.vue', 'LlmTest.vue', 'LlmTrain.vue', 'LlmDeploy.vue', 'LlmAnalytics.vue',
    'DedicatedDeployments.vue', 'TrainAnyModel.vue', 'ProjectStudio.vue', 'ModelsPage.vue'])('%s uses MachinePicker', name => {
    expect(source(name)).toContain("import MachinePicker from './MachinePicker.vue'");
    expect(source(name)).toContain('<MachinePicker');
  });

  it('no page lists machines with their fee or fit words in a dropdown of its own', () => {
    for (const name of pages) {
      const options = source(name).match(/<option v-for="\w+ in [^"]*achines[^"]*"[^>]*>[^<]*<\/option>/g) || [];
      expect(options.filter(o => /price_text|why_not|fits/.test(o)), name).toEqual([]);
    }
  });

  it('the evaluation pages and the merge choice offer your machines first, then AADML', async () => {
    const { default: LlmAnalytics } = await import('../../../training-data/src/components/LlmAnalytics.vue');
    const { default: ModelsPage } = await import('../../../training-data/src/components/ModelsPage.vue');
    const { default: LlmDeploy } = await import('../../../training-data/src/components/LlmDeploy.vue');
    for (const page of [LlmAnalytics, ModelsPage, LlmDeploy]) expect(page).toBeTruthy();       // each compiles
    const wrapper = await picker([MINE], {}, { aadml: { title: "AADML's machines", small: 'as always', text: 'x', value: '' } });
    expect(groups(wrapper)).toEqual(['Your machines', "AADML's machines", 'CPU']);
    expect(last(wrapper)).toEqual(['machine:7']);
  });
});

describe('Only the newest read changes the picker (ADM-1460)', () => {
  it('a stale refusal that answers after the newer list never replaces it', async () => {
    // Live, 2026-12-04: switching projects asked first with the previous project's dataset version; its refusal came
    // last and "Choose the dataset version to train from." stayed until Read again.
    let refuseStale;
    const stale = () => new Promise((_, reject) => { refuseStale = () => reject(new Error('Choose the dataset version to train from.')); });
    const wrapper = mount(MachinePicker, { props: { load: stale, modelValue: '' } });
    await wrapper.setProps({ load: async () => ({ machines: [MINE, GPU], note: '' }) });
    await flushPromises();
    refuseStale();
    await flushPromises();
    expect(wrapper.text()).not.toContain('Choose the dataset version');
    expect(option(wrapper, 'machine:7')).toBeTruthy();
    expect(last(wrapper)).toEqual(['machine:7']);
  });
});

describe('A project that keeps its data off the machines AADML rents (ADM-1462 A7)', () => {
  const WHY = 'The project\'s data-use answers keep its data off the GPU machines AADML rents. Train on one of your own machines, or the Owner allows them in the project\'s Settings › Data use.';
  it('offers only the person\'s own machines and says why, with no Auto and no rented GPU or CPU', async () => {
    const wrapper = await picker([GPU, CPU, BUSY, MINE], {}, { rentedRefused: WHY });
    expect(groups(wrapper)).toEqual(['Your machines']);
    expect(option(wrapper, '__auto')).toBeUndefined();
    expect(wrapper.find('[data-test="rented-refused"]').text()).toBe(WHY);
    expect(last(wrapper)).toEqual(['machine:7']);                    // the machine of theirs that can run it
  });

  it('chooses nothing, never Auto, when none of the person\'s machines can run it', async () => {
    const wrapper = await picker([GPU, CPU, OFF], {}, { rentedRefused: WHY });
    expect(last(wrapper)).toEqual(['']);
    expect(wrapper.text()).not.toContain('At Start, the cheapest machine');
  });
});
