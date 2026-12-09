// @vitest-environment jsdom
// A stream runs a workflow, and only a workflow (ADM-1448 D4; VISION_WORKFLOWS_PLAN.md 5.2): the New stream dialog
// always shows the workflow select, lists the published frame workflows the server offers (options.workflows) and posts
// the chosen one with the project and its frame Inputs, never a model, detector, find, barcodes or sounds; the server's
// refusal of the workflow or of its inputs is shown next to its field; with none, the dialog says how to make one,
// links to the builder's examples and Start stays off. A stream row names its workflow.
import { mount, flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const started = [];
const STREAM = '00000000-0000-4000-8000-000000000031';
const DESK_WATCH = '00000000-0000-4000-8000-000000000012';
const DOOR_COUNT = '00000000-0000-4000-8000-000000000014';
const state = { workflows: [], refuse: null };
// A row as the server sends it now: no model, detector, find, read_codes or codes.
const ROW = { id: STREAM, state: 'running', inputs: {}, on_machine: false, listen: false, sound_model: '',
  workflow: { id: DESK_WATCH, name: 'Desk watch', version: 3 }, project: { ref: 'p1', name: 'Office' }, source: 'Desk camera',
  source_kind: 'saved', source_kind_label: 'Saved camera', fps: 1, frames: 4, frames_failed: 0, max_frames: 600,
  video_seconds: 4, continuous: false, has_results: true, may: { stop: true },
  last: { frame: 3, t: 3, objects: [{ class: 'person', score: 0.9, box: [0.1, 0.1, 0.2, 0.3] }], classes: { person: 1 } } };
function listPage() {
  return {
    streams: [ROW], may: { start: true }, terms: { accepted: true },
    options: { projects: [{ ref: 'p1', name: 'Office' }], listen: { consent: 'The people near this camera are told that its sound is analysed.' },
      fps: [1, 2], default_fps: 1, cap: { seconds: 600 }, upload: { bytes: 100 * 1024 * 1024, extensions: ['mp4'] },
      workflows: state.workflows },
  };
}
vi.mock('../../../training-data/src/api/streaming.js', async (real) => {
  const actual = await real();
  return {
    ...actual,
    streamingApi: {
      ...actual.streamingApi,
      list: vi.fn(async () => listPage()),
      get: vi.fn(async id => ({ stream: { ...ROW, id } })),
      start: vi.fn(async args => {
        started.push(args);
        if (state.refuse) throw state.refuse;
        return { ...listPage(), said: 'The stream of the workflow Desk watch (version 3) is queued.', stream: ROW };
      }),
    },
  };
});
import StreamingTab from '../../../training-data/src/components/StreamingTab.vue';

const STUBS = {
  VideoSources: { template: '<div class="vs-stub"/>', methods: { load() {}, openAdd() {} } },
  CameraEvents: true, WorkplaceTab: true, CameraRecordings: true, StreamingTermsDialog: true, DeploymentHeader: true,
  DeploymentToolbar: { template: '<div class="tb"><slot/></div>' },
  UiDialog: { props: ['open', 'title'], template: '<div v-if="open" class="dlg" :data-title="title"><slot/></div>' },
};
async function openDialog() {
  const w = mount(StreamingTab, { attachTo: document.body, global: { stubs: STUBS } });
  await flushPromises();
  await w.findAll('button').find(b => b.text().includes('New stream')).trigger('click');
  await flushPromises();
  return w;
}
const RETIRED = ['model', 'detector', 'find', 'readCodes', 'listen', 'soundModel'];
async function byAddress(w) {
  await w.findAll('button[role="radio"]').find(b => b.text().includes('Stream address')).trigger('click');
  await w.find('#st-address').setValue('rtsp://cam.example.com/live');
}
async function submit(w) { await w.find('form.st-form').trigger('submit'); await flushPromises(); }

describe('a stream answered by a workflow', () => {
  beforeEach(() => { started.length = 0; state.workflows = []; state.refuse = null; document.body.innerHTML = ''; });

  it('names the workflow and its version where a model name is shown, with its counts', async () => {
    const w = mount(StreamingTab, { attachTo: document.body, global: { stubs: STUBS } });
    await flushPromises();
    expect(w.find('td[data-label="Project and workflow"]').text()).toContain('Workflow: Desk watch v3');
    expect(w.find('.st-found').text()).toBe('Newest: person 1');
    w.unmount();
  });

  it('lists the published frame workflows and posts the chosen one with the project, never a retired choice', async () => {
    state.workflows = [{ id: DESK_WATCH, name: 'Desk watch', version: 3 }, { id: DOOR_COUNT, name: 'Door count', version: 1 }];
    const w = await openDialog();
    // The model, ready detector, Find by name, Read barcodes and Listen for sounds choices are gone.
    for (const gone of ['#st-model', '#st-detector', '#st-find', '#st-sound-model', '[data-test="st-use-workflow"]', '[data-test="st-listen"]']) expect(w.find(gone).exists()).toBe(false);
    expect(w.text()).not.toContain('Read barcodes');
    expect(w.text()).not.toContain('Ready detector');
    const select = w.find('[data-test="st-workflow"]');
    expect(select.findAll('option').map(o => o.text())).toEqual(['Choose a workflow', 'Desk watch v3', 'Door count v1']);
    await select.setValue(DOOR_COUNT);
    await submit(w);
    expect(started).toHaveLength(0);                            // no video chosen yet: the dialog says so first
    await byAddress(w);
    await submit(w);
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({ project: 'p1', workflow: DOOR_COUNT, address: 'rtsp://cam.example.com/live' });
    for (const name of RETIRED) expect(started[0]).not.toHaveProperty(name);
    w.unmount();
  });

  it('shows the chosen workflow\'s Inputs with their defaults, typed, and sends them as inputs', async () => {
    state.workflows = [{ id: DESK_WATCH, name: 'Desk watch', version: 3, inputs: [
      { name: 'classes', type: 'list', default: ['person', 'chair'] }, { name: 'threshold', type: 'number', default: 0.5 },
      { name: 'alarm', type: 'boolean', default: false }, { name: 'note', type: 'text', default: 'desk' }] }];
    const w = await openDialog();
    expect(w.find('[data-test="frame-inputs"] legend').text()).toBe('Inputs');
    const list = w.find('#st-input-classes'); const number = w.find('#st-input-threshold');
    const yes = w.find('#st-input-alarm'); const text = w.find('#st-input-note');
    expect(list.element.value).toBe('person, chair');
    expect(number.attributes('type')).toBe('number');
    expect(number.attributes('inputmode')).toBe('decimal');
    expect(number.element.value).toBe('0.5');
    expect(yes.attributes('type')).toBe('checkbox');
    expect(yes.element.checked).toBe(false);
    expect(text.element.value).toBe('desk');
    // Every field has its label.
    for (const id of ['classes', 'threshold', 'alarm', 'note']) expect(w.find(`label[for="st-input-${id}"]`).exists()).toBe(true);
    expect(w.find('label[for="st-input-classes"]').text()).toContain('comma separated');
    await list.setValue('car, truck ,');
    await number.setValue('0.8');
    await yes.setValue(true);
    await byAddress(w);
    await submit(w);
    expect(started).toHaveLength(1);
    expect(started[0].inputs).toEqual({ classes: ['car', 'truck'], threshold: 0.8, alarm: true, note: 'desk' });
    w.unmount();
  });

  it('an input that cannot be sent is said at its field and keeps Start off; the server\'s refusal is said under the Inputs', async () => {
    state.workflows = [{ id: DESK_WATCH, name: 'Desk watch', version: 3, inputs: [{ name: 'note', type: 'text', default: '' }] }];
    const w = await openDialog();
    await w.find('#st-input-note').setValue('x'.repeat(2001));
    expect(w.find('#st-input-note-error').text()).toBe('note is at most 2000 characters.');
    expect(w.find('#st-input-note').attributes('aria-invalid')).toBe('true');
    expect(w.find('#st-start-why').text()).toContain('An input of the workflow cannot be sent');
    await byAddress(w);
    await submit(w);
    expect(started).toHaveLength(0);
    await w.find('#st-input-note').setValue('ok');
    state.refuse = Object.assign(new Error('note is not one of the inputs.'), { status: 400, field: 'inputs', code: 'invalid' });
    await submit(w);
    expect(started).toHaveLength(1);
    expect(w.find('[data-test="fi-server-error"]').text()).toBe('note is not one of the inputs.');
    w.unmount();
  });

  it('a stream row without a model, a detector or barcodes shows its workflow and no barcode panel', async () => {
    const w = mount(StreamingTab, { attachTo: document.body, global: { stubs: STUBS } });
    await flushPromises();
    expect(w.find('td[data-label="Project and workflow"] small').text()).toBe('Workflow: Desk watch v3');
    await w.findAll('button').find(b => b.text() === 'Open').trigger('click');
    await flushPromises();
    expect(w.find('#st-view-title').text()).toContain('Workflow: Desk watch v3');
    expect(w.text()).not.toContain('Barcodes');
    w.unmount();
  });

  it('shows the server\'s refusal of the workflow next to its field', async () => {
    state.workflows = [{ id: DESK_WATCH, name: 'Desk watch', version: 3 }];
    state.refuse = Object.assign(new Error('Find objects (find) cannot run on a frame.'), { status: 400, field: 'workflow', code: 'frame.step_not_allowed' });
    const w = await openDialog();
    await byAddress(w);
    await submit(w);
    expect(w.find('#st-workflow-error').text()).toBe('Find objects (find) cannot run on a frame.');
    expect(w.find('[data-test="st-workflow"]').attributes('aria-invalid')).toBe('true');
    w.unmount();
  });

  it('a row says what is of its annotated video, and the open stream shows it (ADM-1351 phase 3)', async () => {
    const saved = ROW.annotated_video;
    ROW.annotated_video = { state: 'making', frames: 0, error: '' };
    const w = mount(StreamingTab, { attachTo: document.body, global: { stubs: STUBS } });
    await flushPromises();
    expect(w.find('[data-test="st-row-video"]').text()).toBe('Making the annotated video…');
    await w.findAll('button').find(b => b.text() === 'Open').trigger('click');
    await flushPromises();
    expect(w.find('#st-view [data-test="annotated-video"]').text()).toContain('Making the annotated video…');
    ROW.annotated_video = saved;
    w.unmount();
  });

  // ADM-1448 Phase 2: a workflow with a Sounds heard step listens to the camera; its stream asks the listening consent
  // and sends it with no sound model of its own (the step chooses it).
  it('a workflow that listens asks the listening consent and sends it, with no sound model', async () => {
    state.workflows = [{ id: DESK_WATCH, name: 'Glass watch', version: 2, listens: true }, { id: DOOR_COUNT, name: 'Door count', version: 1 }];
    const w = await openDialog();
    await w.find('[data-test="st-workflow"]').setValue(DOOR_COUNT);
    expect(w.find('[data-test="st-workflow-consent"]').exists()).toBe(false);   // a workflow that does not listen asks nothing
    await w.find('[data-test="st-workflow"]').setValue(DESK_WATCH);
    expect(w.find('[data-test="st-workflow-listens"]').text()).toContain('Sounds heard step');
    await byAddress(w);
    await submit(w);
    expect(started).toHaveLength(0);                            // not without the consent
    await w.find('[data-test="st-workflow-consent"]').setValue(true);
    await submit(w);
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({ workflow: DESK_WATCH, listenConsent: true });
    expect(started[0]).not.toHaveProperty('soundModel');
    w.unmount();
  });

  it('when the server says the workflow listens (field listen), the dialog asks the consent and starts again', async () => {
    state.workflows = [{ id: DESK_WATCH, name: 'Glass watch', version: 2 }];
    state.refuse = Object.assign(new Error('Confirm that the people near this camera are told its sound is analysed.'), { status: 400, field: 'listen', code: 'invalid' });
    const w = await openDialog();
    await byAddress(w);
    await submit(w);
    expect(started[0].listenConsent).toBe(false);
    expect(w.text()).toContain('Confirm that the people near this camera are told its sound is analysed.');
    state.refuse = null;
    await w.find('[data-test="st-workflow-consent"]').setValue(true);
    await submit(w);
    expect(started).toHaveLength(2);
    expect(started[1]).toMatchObject({ workflow: DESK_WATCH, listenConsent: true });
    w.unmount();
  });

  it('the start sends listen_consent alone for a workflow that listens', async () => {
    const { streamingApi: real } = await vi.importActual('../../../training-data/src/api/streaming.js');
    const sent = [];
    const fetchStub = vi.fn(async (url, init) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { 'content-type': 'application/json' } }); });
    vi.stubGlobal('fetch', fetchStub);
    try {
      await real.start({ project: 'p1', fps: 1, address: 'rtsp://cam.example.com/live', workflow: DESK_WATCH, listenConsent: true });
    } finally { vi.unstubAllGlobals(); }
    expect(sent[0]).toMatchObject({ project: 'p1', workflow: DESK_WATCH, listen_consent: true });
    expect(sent[0]).not.toHaveProperty('listen');
    expect(sent[0]).not.toHaveProperty('sound_model');
  });

  it('with no frame workflow, Start is off with the reason and the dialog links to the builder\'s examples', async () => {
    const w = await openDialog();
    expect(w.find('[data-test="st-workflow"]').attributes('disabled')).toBeDefined();
    expect(w.find('[data-test="st-no-workflow"]').text()).toContain('starts with "Each camera frame", then publish it');
    const examples = w.find('[data-test="st-examples-link"]');
    expect(examples.attributes('href')).toBe('/dashboard/workflow-builder?examples=1');
    expect(examples.text()).toContain('Start from an example');
    const builder = w.find('[data-test="st-builder-link"]');
    expect(builder.attributes('href')).toBe('/dashboard/workflow-builder');
    for (const link of [examples, builder]) {
      expect(link.attributes('target')).toBe('_blank');
      expect(link.attributes('rel')).toBe('noopener noreferrer');
    }
    const start = w.findAll('button[type="submit"]').at(-1);
    expect(start.attributes('disabled')).toBeDefined();
    expect(w.find('#st-start-why').text()).toContain('A stream needs a workflow that answers frames');
    await byAddress(w);
    await submit(w);
    expect(started).toHaveLength(0);
    w.unmount();
  });

  // ADM-1517 Phase 4: the open stream of a saved camera plays the camera live through the shared player (LiveView,
  // with src/live/AnnotatedPlayer.vue), with its boxes and the frame's JSON; a stream of a file shows no live view.
  it('the open stream of a saved camera plays it live with the frame JSON, and a stream of a file does not', async () => {
    const CAM = '00000000-0000-4000-8000-000000000041';
    const stubs = { ...STUBS, LiveView: { name: 'LiveView', props: { source: Object, streamId: String, inline: Boolean, showJson: Boolean }, template: '<div class="lv-stub"/>' } };
    ROW.video_source = { id: CAM, name: 'Desk camera' };
    const w = mount(StreamingTab, { attachTo: document.body, global: { stubs } });
    await flushPromises();
    w.findComponent('.vs-stub').vm.$emit('loaded', { sources: [{ id: CAM, name: 'Desk camera', kind: 'rtmp' }] });
    await w.findAll('button').find(b => b.text() === 'Open').trigger('click');
    await flushPromises();
    const view = w.findComponent({ name: 'LiveView' });
    expect(view.exists()).toBe(true);
    expect(view.props()).toMatchObject({ streamId: STREAM, inline: true, showJson: true });
    expect(view.props('source').id).toBe(CAM);
    w.unmount();
    ROW.video_source = null;
    const other = mount(StreamingTab, { attachTo: document.body, global: { stubs } });
    await flushPromises();
    await other.findAll('button').find(b => b.text() === 'Open').trigger('click');
    await flushPromises();
    expect(other.findComponent({ name: 'LiveView' }).exists()).toBe(false);
    delete ROW.video_source;
    other.unmount();
  });
});
