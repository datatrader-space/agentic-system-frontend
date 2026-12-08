// @vitest-environment jsdom
// ADM-1448 (CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.3, §10.4): each camera step's window writes EXACTLY the data
// shape the engine reads, through the step window (NodeSettings picks the editor; Save writes one history entry). The
// lists the windows pick from (cameras, devices, people) are the workflow's own workspace's: a workflow of another
// workspace reads none of them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'

const api = vi.hoisted(() => ({
  get: vi.fn(async () => ({ data: [] })),
  getWorkspaceCameras: vi.fn(),
  getCameraZones: vi.fn(),
  getCameraEndpoints: vi.fn(),
  getWorkspacePeople: vi.fn(),
}))
vi.mock('@/services/api', () => ({ default: api }))

const { default: NodeSettings } = await import('./NodeSettings.vue')
const { editorHarness } = await import('../wfNodeModal.testHarness')
const { resetCameraLists } = await import('./cameraLists')
const { wfDefaultData } = await import('@/config/wfNodeDefinitions')
const { alertMembers, toggleMember } = await import('./cameraSteps')

// The ids are UUIDs, as the API names them (ADM-1452); the old number is the last digits.
const WS = '00000000-0000-4000-8000-000000000007'
const WS_OTHER = '00000000-0000-4000-8000-000000000009'
const GATE = '00000000-0000-4000-8000-000000000003'
const SIREN = '00000000-0000-4000-8000-000000000021'
const OUR_SYSTEM = '00000000-0000-4000-8000-000000000022'
const AYESHA = '00000000-0000-4000-8000-000000000005'
const BILAL = '00000000-0000-4000-8000-000000000006'

let wrapper
beforeEach(() => {
  resetCameraLists()
  localStorage.setItem('activeWorkspaceId', WS)
  api.getWorkspaceCameras.mockReset().mockResolvedValue({ data: { sources: [{ id: GATE, name: 'Gate', thumbnail: 'https://bucket.example/g.jpg' }] } })
  api.getCameraZones.mockReset().mockResolvedValue({ data: { zones: [] } })
  api.getCameraEndpoints.mockReset().mockResolvedValue({ data: { endpoints: [
    { id: SIREN, kind: 'device', name: 'Gate siren', active: true },
    { id: OUR_SYSTEM, kind: 'webhook', name: 'Our system', active: true },
  ] } })
  api.getWorkspacePeople.mockReset().mockResolvedValue({ data: { people: [
    { id: AYESHA, name: 'Ayesha', email: 'ayesha@example.com', you: true },
    { id: BILAL, name: 'Bilal', email: 'bilal@example.com', you: false },
  ] } })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; localStorage.clear(); document.body.innerHTML = '' })

function mountStep(type, { data = wfDefaultData(type), workspace = null, readOnly = false } = {}) {
  const ctx = editorHarness({ nodeId: 's', nodes: [{ id: 's', type, data }], readOnly, render: () => h(NodeSettings, { tab: 'settings' }) })
  if (workspace !== null) ctx.doc.meta.workspace = workspace
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const saved = (ctx) => { expect(ctx.save()).toBe(true); return ctx.doc.nodes.value[0].data }
const board = () => {
  const el = wrapper.get('.fse-board')
  el.element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 })
  return el
}
const button = (text) => wrapper.findAll('button').find((b) => b.text() === text)

describe('In zone and Time in zone: zone { name, points, anchor }', () => {
  it('In zone draws its zone and keeps its other settings from the registry', async () => {
    const ctx = mountStep('vision.zone')
    await flushPromises()
    await wrapper.get('input[id$="-shape-name"]').setValue('Gate area')
    for (const [x, y] of [[10, 10], [90, 10], [50, 80]]) await board().trigger('click', { clientX: x, clientY: y })
    await wrapper.get('select[id$="-shape-anchor"]').setValue('center')
    expect(saved(ctx)).toEqual({
      detections: '', keep: 'inside',
      zone: { name: 'Gate area', points: [[0.1, 0.1], [0.9, 0.1], [0.5, 0.8]], anchor: 'center' },
    })
    // The registry's other fields (Detections, Keep) are drawn; the shape is not drawn twice.
    expect(wrapper.text()).toContain('Keep')
    expect(wrapper.findAll('.fse').length).toBe(1)
  })

  it('Time in zone writes the same zone shape', async () => {
    const ctx = mountStep('vision.time_in_zone')
    await flushPromises()
    await wrapper.get('input[id$="-shape-name"]').setValue('Bay 1')
    for (const [x, y] of [[0, 0], [100, 0], [100, 100], [0, 100]]) await board().trigger('click', { clientX: x, clientY: y })
    expect(saved(ctx)).toEqual({ detections: '', min_seconds: 0, zone: { name: 'Bay 1', points: [[0, 0], [1, 0], [1, 1], [0, 1]], anchor: 'bottom' } })
  })
})

describe('Motion: the whole picture, or only a zone it may draw', () => {
  it('watches the whole picture until asked to watch a zone, and back', async () => {
    const ctx = mountStep('vision.motion')
    await flushPromises()
    expect(wrapper.text()).toContain('The whole picture is watched.')
    expect(wrapper.find('.fse').exists()).toBe(false)
    expect(ctx.editor.data.value).toMatchObject({ image: '{{trigger.image}}', sensitivity: 'medium', zone: null })
    await button('Watch only a zone').trigger('click')
    await wrapper.get('input[id$="-shape-name"]').setValue('Door')
    for (const [x, y] of [[50, 0], [100, 0], [100, 100]]) await board().trigger('click', { clientX: x, clientY: y })
    expect(saved(ctx).zone).toEqual({ name: 'Door', points: [[0.5, 0], [1, 0], [1, 1]], anchor: 'bottom' })
    await button('Watch the whole picture').trigger('click')
    expect(saved(ctx).zone).toBeNull()
  })
})

describe('Line counter: line { name, points }', () => {
  it('draws two points and writes no anchor', async () => {
    const ctx = mountStep('vision.line_counter')
    await flushPromises()
    await wrapper.get('input[id$="-shape-name"]').setValue('Door')
    await board().trigger('click', { clientX: 20, clientY: 50 })
    await board().trigger('click', { clientX: 80, clientY: 50 })
    expect(saved(ctx)).toEqual({ detections: '', classes: '', line: { name: 'Door', points: [[0.2, 0.5], [0.8, 0.5]] } })
  })
})

describe('Stays / absent: condition { match, filters: [{ left, op, right }] }, seconds, mode', () => {
  it('uses the Router\'s filter rows and writes the condition in their shape', async () => {
    const ctx = mountStep('logic.stays')
    await wrapper.get('[id$="-f-0-left"]').setValue('{{nodes.count.output.count}}')
    await wrapper.get('select[aria-label="Condition filter 1 operator"]').setValue('gt')
    await wrapper.get('[id$="-f-0-right"]').setValue('0')
    await button('Add filter').trigger('click')
    await wrapper.get('select[aria-label="Condition filter 2 operator"]').setValue('not_empty')
    expect(wrapper.find('[id$="-f-1-right"]').exists()).toBe(false)         // an operator with no value to compare
    await wrapper.get('select[id$="-m"]').setValue('any')
    expect(wrapper.text()).toContain('held for 10 seconds')
    expect(saved(ctx)).toEqual({
      condition: { match: 'any', filters: [{ left: '{{nodes.count.output.count}}', op: 'gt', right: '0' }, { left: '', op: 'not_empty', right: '' }] },
      seconds: 10, mode: 'stays',
    })
  })

  it('a filter is removed with its own button', async () => {
    const ctx = mountStep('logic.stays')
    await wrapper.get('button[aria-label="Remove condition filter 1"]').trigger('click')
    expect(wrapper.text()).toContain('No filters: the condition always holds.')
    expect(saved(ctx).condition).toEqual({ match: 'all', filters: [] })
  })
})

describe('Schedule window: days (Monday 0), start, end, tz', () => {
  it('writes the days in order, the times and the timezone', async () => {
    const ctx = mountStep('logic.schedule_window', { data: { days: [0, 1, 2, 3, 4], start: '09:00', end: '18:00', tz: 'Asia/Karachi' } })
    await wrapper.get('button[aria-label="Friday"]').trigger('click')      // off
    await wrapper.get('button[aria-label="Sunday"]').trigger('click')      // on
    expect(wrapper.get('button[aria-label="Sunday"]').attributes('aria-pressed')).toBe('true')
    await wrapper.get('input[id$="-start"]').setValue('22:00')
    await wrapper.get('input[id$="-end"]').setValue('06:00')
    expect(wrapper.text()).toContain('It runs over midnight')
    await wrapper.get('select[id$="-tz"]').setValue('UTC')
    expect(saved(ctx)).toEqual({ days: [0, 1, 2, 3, 6], start: '22:00', end: '06:00', tz: 'UTC' })
  })

  it('says what is wrong: no day, or the same start and end', async () => {
    mountStep('logic.schedule_window', { data: { days: [], start: '09:00', end: '09:00', tz: 'UTC' } })
    expect(wrapper.get('[role="alert"]').text()).toBe('Choose at least one day.')
  })

  it('a new Schedule window starts in the person\'s own timezone', () => {
    expect(wfDefaultData('logic.schedule_window').tz).toBeTruthy()
  })
})

describe('Alert people: who, critical, message', () => {
  it('a group is written as its name', async () => {
    const ctx = mountStep('action.alert')
    await wrapper.get('input[type="radio"][value="everyone"]').setValue(true)
    await wrapper.findAll('input[type="checkbox"]').at(-1).setValue(true)
    await wrapper.get('textarea').setValue('{{trigger.name}} at the gate')
    expect(saved(ctx)).toEqual({ who: 'everyone', members: '', critical: true, message: '{{trigger.name}} at the gate' })
    expect(api.getWorkspacePeople).not.toHaveBeenCalled()                 // the people are read only to pick them
  })

  it('named people are written as their member ids, from the workflow workspace\'s people', async () => {
    const ctx = mountStep('action.alert')
    await wrapper.get('input[type="radio"][value="members"]').setValue(true)
    await flushPromises()
    expect(api.getWorkspacePeople).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('Tick at least one person.')
    const bilal = wrapper.findAll('label.alr-row').find((l) => l.text().includes('Bilal')).get('input')
    const ayesha = wrapper.findAll('label.alr-row').find((l) => l.text().includes('Ayesha')).get('input')
    await bilal.setValue(true)
    await ayesha.setValue(true)
    await bilal.setValue(false)
    expect(saved(ctx)).toEqual({ who: 'members', members: AYESHA, critical: false, message: '' })
  })

  it('a workflow of another workspace offers none of the active workspace\'s people', async () => {
    mountStep('action.alert', { data: { who: 'members', members: '', critical: false, message: '' }, workspace: WS_OTHER })
    await flushPromises()
    expect(api.getWorkspacePeople).not.toHaveBeenCalled()
    expect(wrapper.findAll('label.alr-row')).toHaveLength(0)
    expect(wrapper.text()).toContain('This workflow is in another workspace.')
  })

  it('a person saved by a number (from before ADM-1452) names nobody: not ticked, not shown, never written back', async () => {
    const ctx = mountStep('action.alert', { data: { who: 'members', members: '5, 9', critical: false, message: '' } })
    await flushPromises()
    expect(wrapper.text()).toContain('Tick at least one person.')
    expect(wrapper.findAll('label.alr-row input:checked')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Unknown person')
    await wrapper.findAll('label.alr-row').find((l) => l.text().includes('Bilal')).get('input').setValue(true)
    expect(saved(ctx).members).toBe(BILAL)
  })

  it('a ticked person who left the workspace stays listed by a generic word, never by their id', async () => {
    const GONE = '00000000-0000-4000-8000-000000000099'
    mountStep('action.alert', { data: { who: 'members', members: GONE, critical: false, message: '' } })
    await flushPromises()
    const gone = wrapper.findAll('label.alr-row').find((l) => l.text().includes('Unknown person'))
    expect(gone.text()).toContain('No longer in this workspace')
    expect(gone.text()).not.toContain(GONE)
  })
})

describe('alertMembers / toggleMember: user UUIDs only', () => {
  it('reads the UUIDs of the members text, once each, lower-cased', () => {
    expect(alertMembers(`${AYESHA}, ${BILAL.toUpperCase()} , ${AYESHA}`)).toEqual([AYESHA, BILAL])
    expect(alertMembers('')).toEqual([])
    expect(alertMembers(null)).toEqual([])
  })

  it('drops a number (an old member id names nobody) and junk', () => {
    expect(alertMembers('5, 9')).toEqual([])
    expect(alertMembers(`5, ${BILAL}, x, -3`)).toEqual([BILAL])
    expect(toggleMember('5, 9', AYESHA, true)).toBe(AYESHA)
    expect(toggleMember(`5, ${AYESHA}, ${BILAL}`, AYESHA, false)).toBe(BILAL)
  })
})

describe('Camera device: endpoint, payload', () => {
  it('offers the workspace\'s device actions only and writes the endpoint id as its UUID', async () => {
    const ctx = mountStep('action.camera_device', { workspace: WS })
    await flushPromises()
    expect(api.getCameraEndpoints).toHaveBeenCalledTimes(1)
    const options = wrapper.findAll('select[id$="-dev"] option').map((o) => o.text())
    expect(options).toEqual(['Choose a device', 'Gate siren'])            // a webhook is not a device
    await wrapper.get('select[id$="-dev"]').setValue(SIREN)
    await wrapper.get('textarea').setValue('{"relay": 1}')
    expect(saved(ctx)).toEqual({ endpoint: SIREN, payload: '{"relay": 1}' })
  })

  it('a workflow of another workspace reads none of the active workspace\'s devices', async () => {
    mountStep('action.camera_device', { workspace: WS_OTHER })
    await flushPromises()
    expect(api.getCameraEndpoints).not.toHaveBeenCalled()
    expect(wrapper.get('select[id$="-dev"]').element.disabled).toBe(true)
  })
})
