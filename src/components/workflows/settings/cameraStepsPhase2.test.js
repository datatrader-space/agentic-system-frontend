// @vitest-environment jsdom
// ADM-1448 Phase 2 (CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §11.2): the step windows of the new camera steps. Each draws
// the registry's fields; the model steps pick from GET …/vision-models/'s own lists (one read for all), and an empty
// list says so in words; Sounds heard ticks its sounds and saves the comma-separated text the engine reads; Object
// removed draws its zone and Left behind may; a Raise event step's name and a Camera event trigger's event name are a
// combobox over the camera event list, where a name typed in can be saved to the active workspace's list.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'

const api = vi.hoisted(() => ({
  get: vi.fn(async () => ({ data: [] })),
  getWorkflowVisionModels: vi.fn(),
  getWorkflowCameraEvents: vi.fn(),
  addCameraEventType: vi.fn(),
  getWorkspaceCameras: vi.fn(async () => ({ data: { sources: [] } })),
  getCameraZones: vi.fn(async () => ({ data: { zones: [] } })),
}))
vi.mock('@/services/api', () => ({ default: api }))

const { default: NodeSettings } = await import('./NodeSettings.vue')
const { editorHarness } = await import('../wfNodeModal.testHarness')
const { resetVisionModels } = await import('./visionModels')
const { resetCameraEvents } = await import('./cameraEvents')
const { resetCameraLists } = await import('./cameraLists')
const { wfDefaultData, wfDef } = await import('@/config/wfNodeDefinitions')
const { HARNESS_WORKFLOW_ID } = await import('../wfNodeModal.testHarness')

// The ids are UUIDs, as the API names them (ADM-1452); the old number is the last digits.
const WS = '00000000-0000-4000-8000-000000000007'
const WS_OTHER = '00000000-0000-4000-8000-000000000009'
const BOTTLES_MODEL = 'project:00000000-0000-4000-8000-000000000004:2'   // a training project's UUID and its version number

const MODELS = {
  models: [{ value: 'ready:sam3', label: 'SAM 3', kind: 'ready' }],
  classifyModels: [{ value: BOTTLES_MODEL, label: 'Bottles: model 2', kind: 'project' }, { value: 'llm:qwen-vl', label: 'Qwen VL', kind: 'llm' }],
  askModels: [{ value: 'llm:qwen-vl', label: 'Qwen VL', kind: 'llm' }, { value: 'camera:florence', label: 'Florence ($0.001)', kind: 'camera' }],
  readModels: [{ value: 'llm:qwen-vl', label: 'Qwen VL', kind: 'llm' }],
  soundModels: [{ value: 'yamnet', label: 'YAMNet ($0.0001)', kind: 'camera' }],
  poseModels: [],
  soundLabels: ['glass breaking', 'scream', 'crying', 'siren'],
}
const EVENTS = [
  { value: 'intrusion', label: 'intrusion', kind: 'standard', description: 'Someone or something entered a zone it should not be in.' },
  { value: 'left behind', label: 'left behind', kind: 'standard', description: 'An object was left with nobody near it.' },
  { value: 'forklift in aisle', label: 'forklift in aisle', kind: 'custom', description: 'A forklift drove into a walking aisle.' },
]

let wrapper
beforeEach(() => {
  resetVisionModels(); resetCameraEvents(); resetCameraLists()
  localStorage.setItem('activeWorkspaceId', WS)
  api.getWorkflowVisionModels.mockReset().mockResolvedValue({ data: MODELS })
  api.getWorkflowCameraEvents.mockReset().mockResolvedValue({ data: { events: EVENTS } })
  api.addCameraEventType.mockReset()
})
afterEach(() => { wrapper?.unmount(); wrapper = null; localStorage.clear(); document.body.innerHTML = '' })

function mountStep(type, { data = wfDefaultData(type), workspace = null, readOnly = false } = {}) {
  const ctx = editorHarness({ nodeId: 's', nodes: [{ id: 's', type, data }], readOnly, render: () => h(NodeSettings, { tab: 'settings' }) })
  if (workspace !== null) ctx.doc.meta.workspace = workspace
  wrapper = mount(ctx.Host, { attachTo: document.body })
  ctx.editor.advanced.value = true                      // every section open: the optional fields are drawn too
  return ctx
}
const saved = (ctx) => { expect(ctx.save()).toBe(true); return ctx.doc.nodes.value[0].data }
const selectFor = (title) => {
  const label = wrapper.findAll('label').find((l) => l.text().replace(/\s*\*$/, '').trim() === title)
  expect(label, title).toBeTruthy()
  return wrapper.get(`[id="${label.attributes('for')}"]`)
}

describe('every new step draws its settings from the registry', () => {
  it.each([
    'vision.classify', 'vision.ask', 'vision.read_text', 'vision.read_codes', 'vision.faces', 'vision.sounds', 'vision.keypoints',
    'vision.draw_masks', 'vision.draw_labels', 'vision.draw_shapes', 'vision.draw_keypoints', 'vision.write_text', 'vision.blur',
    'vision.object_removed', 'vision.left_behind', 'action.record_clip',
  ])('%s', async (type) => {
    mountStep(type)
    await flushPromises()
    expect(wrapper.text()).not.toContain('has no settings the builder knows')
    for (const f of wfDef(type).fields) {
      if (f.type === 'note') expect(wrapper.text()).toContain(f.text.slice(0, 40))
      else if (f.type !== 'zone' && !f.showIf) expect(wrapper.text(), `${type}.${f.key}`).toContain(f.title)
    }
  })
})

describe('the model pickers read their own list of GET …/vision-models/', () => {
  it('Classify offers the classification models and the models that see images, and saves the value', async () => {
    const ctx = mountStep('vision.classify')
    await flushPromises()
    expect(api.getWorkflowVisionModels).toHaveBeenCalledWith(HARNESS_WORKFLOW_ID)
    const select = selectFor('Model')
    expect(select.findAll('option').map((o) => o.text())).toEqual(['Select a model…', 'Bottles: model 2', 'Qwen VL'])
    await select.setValue('0')
    expect(saved(ctx).model).toBe(BOTTLES_MODEL)
  })

  it.each([
    ['vision.ask', 'Model', ['Your default', 'Qwen VL', 'Florence ($0.001)']],
    ['vision.read_text', 'Model', ['Your default', 'Qwen VL']],
    ['vision.sounds', 'Sound model', ['The first that runs', 'YAMNet ($0.0001)']],
  ])('%s offers its list', async (type, title, options) => {
    mountStep(type)
    await flushPromises()
    expect(selectFor(title).findAll('option').map((o) => o.text())).toEqual(options)
  })

  it('one read serves every model step of the workflow', async () => {
    mountStep('vision.ask')
    await flushPromises()
    wrapper.unmount()
    mountStep('vision.classify')
    await flushPromises()
    expect(api.getWorkflowVisionModels).toHaveBeenCalledTimes(1)
  })

  it('an empty list says so in words, not with an empty select', async () => {
    mountStep('vision.keypoints')
    await flushPromises()
    expect(wrapper.text()).toContain('No pose model runs yet.')
    expect(wrapper.find('select').exists()).toBe(false)
  })

  it('a model saved earlier stays shown even when the list is empty now', async () => {
    mountStep('vision.keypoints', { data: { ...wfDefaultData('vision.keypoints'), model: 'rtmpose' } })
    await flushPromises()
    expect(wrapper.text()).not.toContain('No pose model runs yet.')
    expect(wrapper.find('select').text()).toContain('Saved: rtmpose')
  })
})

describe('Sounds heard: the sounds ticked from the server\'s list', () => {
  it('saves the ticked sounds as the comma-separated text, in the list\'s order', async () => {
    const ctx = mountStep('vision.sounds')
    await flushPromises()
    expect(wrapper.text()).toContain('None ticked: it listens for every sound.')
    const box = (name) => wrapper.findAll('label.snd-chip').find((l) => l.text() === name).get('input')
    await box('scream').setValue(true)
    await box('glass breaking').setValue(true)
    expect(wrapper.text()).toContain('Listens for glass breaking, scream.')
    expect(saved(ctx).sounds).toBe('glass breaking, scream')
    await box('scream').setValue(false)
    expect(saved(ctx).sounds).toBe('glass breaking')
  })

  it('heard and quiet are its two outputs', () => {
    expect(wfDef('vision.sounds').branches).toEqual(['heard', 'quiet'])
  })
})

describe('Object removed and Left behind: the zone they watch', () => {
  const board = () => {
    const el = wrapper.get('.fse-board')
    el.element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 })
    return el
  }
  it('Object removed always draws its zone', async () => {
    const ctx = mountStep('vision.object_removed')
    await flushPromises()
    await wrapper.get('input[id$="-shape-name"]').setValue('Desk')
    for (const [x, y] of [[10, 10], [90, 10], [50, 80]]) await board().trigger('click', { clientX: x, clientY: y })
    expect(saved(ctx).zone).toEqual({ name: 'Desk', points: [[0.1, 0.1], [0.9, 0.1], [0.5, 0.8]], anchor: 'center' })
    expect(wrapper.findAll('.fse').length).toBe(1)
  })

  it('Left behind watches the whole picture until asked to watch a zone', async () => {
    const ctx = mountStep('vision.left_behind')
    await flushPromises()
    expect(wrapper.text()).toContain('The whole picture is watched.')
    expect(wrapper.find('.fse').exists()).toBe(false)
    await wrapper.findAll('button').find((b) => b.text() === 'Watch only a zone').trigger('click')
    expect(wrapper.text()).toContain('Only objects left inside this zone count.')
    expect(saved(ctx).zone).toEqual({ name: 'Zone', points: [], anchor: 'center' })
  })

  it('Speed and direction uses Metres across the picture until a road area is drawn, then shows its width and length (ADM-1490)', async () => {
    const ctx = mountStep('vision.speed')
    await flushPromises()
    expect(wrapper.text()).toContain('No road area: speeds use Metres across the picture')
    expect(wrapper.find('.fse').exists()).toBe(false)
    expect(selectFor('Road width (metres)').exists()).toBe(true)
    expect(selectFor('Road length (metres)').exists()).toBe(true)
    await wrapper.get('[data-test="sss-toggle-road"]').trigger('click')
    expect(wrapper.text()).toContain('Speeds are metres on the road a second')
    expect(wrapper.get('.fse label[for$="-name"]').text()).toBe('Road area name')
    expect(saved(ctx).road).toEqual({ name: 'Road', points: [] })
    await wrapper.get('[data-test="sss-toggle-road"]').trigger('click')
    expect(saved(ctx).road).toBeNull()
  })
})

describe('the camera event list: pick, type, or save a new name', () => {
  const input = () => wrapper.get('input[role="combobox"]')
  const options = () => wrapper.findAll('[role="option"]')

  it('Raise event picks a name from the list, each with what it is', async () => {
    const ctx = mountStep('vision.event')
    await flushPromises()
    expect(api.getWorkflowCameraEvents).toHaveBeenCalledWith(HARNESS_WORKFLOW_ID)
    await input().trigger('focus')
    expect(input().attributes('aria-expanded')).toBe('true')
    expect(options().map((o) => o.find('.wcb-opt-name').text())).toEqual(['intrusion', 'left behind', 'forklift in aisleThis workspace'])
    expect(options()[0].text()).toContain('Someone or something entered')
    await input().trigger('keydown', { key: 'ArrowDown' })
    await input().trigger('keydown', { key: 'ArrowDown' })
    expect(input().attributes('aria-activedescendant')).toMatch(/-opt-1$/)
    await input().trigger('keydown', { key: 'Enter' })
    expect(input().attributes('aria-expanded')).toBe('false')
    expect(saved(ctx).name).toBe('left behind')
  })

  it('typing filters the list; a name not in it is still taken', async () => {
    const ctx = mountStep('vision.event')
    await flushPromises()
    await input().setValue('fork')
    expect(options().map((o) => o.find('.wcb-opt-name').text())).toEqual(['forklift in aisleThis workspace'])
    await input().setValue('bag at the gate')
    expect(options()).toHaveLength(0)
    expect(wrapper.text()).toContain('Nothing in the list matches. The name you typed is used.')
    expect(saved(ctx).name).toBe('bag at the gate')
  })

  it('"Save to the event list" posts the name and its description, then reads the list again', async () => {
    api.addCameraEventType.mockResolvedValue({ data: { said: 'The event "bag at the gate" is added.' } })
    mountStep('vision.event')
    await flushPromises()
    await input().setValue('bag at the gate')
    expect(wrapper.text()).toContain('"bag at the gate" is not in the list yet.')
    api.getWorkflowCameraEvents.mockResolvedValue({ data: { events: [...EVENTS, { value: 'bag at the gate', label: 'bag at the gate', kind: 'custom', description: 'A bag left.' }] } })
    await wrapper.findAll('button').find((b) => b.text() === 'Save to the event list').trigger('click')
    await wrapper.get('input[id$="-desc"]').setValue('A bag left.')
    await wrapper.findAll('button').find((b) => b.text() === 'Save "bag at the gate"').trigger('click')
    await flushPromises()
    expect(api.addCameraEventType).toHaveBeenCalledWith({ name: 'bag at the gate', description: 'A bag left.' })
    expect(api.getWorkflowCameraEvents).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('The event "bag at the gate" is added.')
    expect(wrapper.text()).not.toContain('is not in the list yet')
  })

  it('a refusal is said in the server\'s words (409 exists)', async () => {
    api.addCameraEventType.mockRejectedValue({ response: { status: 409, data: { error: 'This workspace has an event named "Bag at the gate" already.', code: 'exists', field: 'name' } } })
    mountStep('vision.event')
    await flushPromises()
    await input().setValue('bag at the gate')
    await wrapper.findAll('button').find((b) => b.text() === 'Save to the event list').trigger('click')
    await wrapper.findAll('button').find((b) => b.text() === 'Save "bag at the gate"').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('This workspace has an event named "Bag at the gate" already.')
    expect(api.getWorkflowCameraEvents).toHaveBeenCalledTimes(1)
  })

  it('a workflow of another workspace never saves to the active workspace\'s list', async () => {
    mountStep('vision.event', { workspace: WS_OTHER })
    await flushPromises()
    await input().setValue('bag at the gate')
    expect(wrapper.findAll('button').some((b) => b.text() === 'Save to the event list')).toBe(false)
    expect(wrapper.text()).toContain('This workflow is in another workspace.')
    expect(api.addCameraEventType).not.toHaveBeenCalled()
  })

  it('the Camera event trigger\'s event name uses the same list', async () => {
    const ctx = mountStep('trigger.training.stream_event')
    await flushPromises()
    await input().trigger('focus')
    await options()[0].trigger('mousedown')
    expect(saved(ctx).event_name).toBe('intrusion')
  })
})
