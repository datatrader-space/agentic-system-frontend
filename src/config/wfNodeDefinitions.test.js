// The Workflow Builder's step registry comes from the server (ADM-1351, D4): it is taken into the exported objects in
// place, with only icons and categories kept here; it is read once per page session, and a failed read is not kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import fixture from './__fixtures__/wfStepTypes.json'
import {
  WF_NODE_DEFS, WF_TYPES, WF_PALETTE_ORDER, WF_ICONS, WF_CATEGORIES, WF_KINDS, setStepRegistry, resetStepRegistry,
  stepRegistryReady, wfDef, wfIcon, wfBranchHandles, routerHandles, wfFields, wfDefaultData, wfOutputSample, wfPaletteItems, wfFieldShown, wfForeachInner, wfForeachInnerTypes,
} from './wfNodeDefinitions'

const apiMock = vi.hoisted(() => ({ getWorkflowStepTypes: vi.fn() }))
vi.mock('@/services/api', () => ({ default: apiMock }))
const { loadStepRegistry, resetStepRegistryLoad } = await import('./wfStepRegistry')

const lucide = createRequire(import.meta.url)('@iconify-json/lucide/icons.json')
const hasLucide = (name) => name.startsWith('lucide:') && !!(lucide.icons[name.slice(7)] || lucide.aliases?.[name.slice(7)])
const fresh = () => JSON.parse(JSON.stringify(fixture))

afterEach(() => { setStepRegistry(fresh()) })

describe('the registry taken from the server', () => {
  it('fills the exported objects in place, mapping the server names', () => {
    const defs = WF_NODE_DEFS
    const types = WF_TYPES
    resetStepRegistry()
    expect(stepRegistryReady()).toBe(false)
    expect(Object.keys(WF_NODE_DEFS)).toHaveLength(0)
    setStepRegistry(fresh())
    expect(WF_NODE_DEFS).toBe(defs)
    expect(WF_TYPES).toBe(types)
    expect(stepRegistryReady()).toBe(true)
    expect(WF_TYPES).toEqual(fixture.steps.map((s) => s.type))
    expect(WF_KINDS).toContain('detections')
    expect(wfDef('action.mcp_tool').paletteHidden).toBe(true)
    expect(WF_PALETTE_ORDER).not.toContain('action.mcp_tool')
    expect(wfDef('logic.approval').customTail).toBe('approval')
    expect(wfDef('trigger.schedule').customTail).toBeUndefined()
    expect(wfDef('action.http').outputSample).toEqual({ status_code: 200, text: 'response body' })
    expect(wfOutputSample('trigger.webhook')).toBeNull()
    expect(wfFields('trigger.webhook')).toBeNull()
    expect(wfDef('vision.model').billable).toBe(true)
    expect(wfDef('vision.model').outputs.detections.kind).toBe('detections')
    expect(wfDef('vision.model').inputs).toEqual({ image: ['image'] })
  })

  it('carries the 19 existing step types and the four vision steps', () => {
    for (const type of ['media.generate', 'trigger.manual', 'trigger.schedule', 'trigger.webhook', 'trigger.channel', 'trigger.connector',
      'trigger.training.stream_event', 'agent.run', 'llm.call', 'action.tool', 'action.mcp_tool', 'action.script', 'action.channel',
      'action.http', 'logic.condition', 'logic.approval', 'logic.foreach', 'logic.delay', 'action.subworkflow']) {
      expect(wfDef(type), type).toBeTruthy()
    }
    expect(wfDefaultData('vision.model')).toEqual({ image: '', model: '', classes: '', threshold: null, merge: 'same' })
    expect(wfDefaultData('vision.filter')).toEqual({ detections: '', classes: '', min_score: null, zone: null })
    expect(wfDefaultData('vision.crop')).toEqual({ detections: '', padding: 0, max: 20 })
    expect(wfDefaultData('vision.draw')).toEqual({ detections: '', labels: true })
    expect(wfPaletteItems().map((i) => i.type)).toEqual(expect.arrayContaining(['vision.model', 'vision.filter', 'vision.crop', 'vision.draw']))
    const inputs = wfFields('trigger.manual').find((f) => f.key === 'inputs')
    expect(inputs.cols.map((c) => c.key)).toEqual(['key', 'type', 'default', 'required'])
    expect(inputs.cols[1].options).toEqual([['text', 'Text'], ['image', 'Image']])
    // ADM-1466: a manual input can be marked Required, a checkbox column.
    expect(inputs.cols[3]).toMatchObject({ key: 'required', type: 'boolean', ph: 'Required' })
    // ADM-1466: a Run agent step may name a Code workspace, and says what it changed there.
    expect(wfDefaultData('agent.run')).toMatchObject({ code_workspace: null })
    expect(Object.keys(wfDef('agent.run').outputs)).toEqual(expect.arrayContaining(['changes', 'project', 'source_control']))
  })

  it('maps frame_mode: the frame trigger, the vision steps, the flow steps (ADM-1413) and a Data table or SQL database Insert may run on a camera frame', () => {
    expect(wfDef('trigger.frame')).toMatchObject({ trigger: true, frameMode: true, label: 'Each camera frame', icon: 'lucide:aperture' })
    expect(wfOutputSample('trigger.frame')).toMatchObject({ image: { kind: 'image' }, frame: 0, source: { name: 'Camera' } })
    const frame = WF_TYPES.filter((t) => wfDef(t).frameMode).sort()
    // ADM-1363: a Data table or SQL database step may follow a frame trigger (its Insert rows are buffered per stream).
    // ADM-1413: Router, Iterator, the two aggregators and Set variable have no side effects, so they may too; the retired
    // Condition and For-each still may (an old frame workflow keeps running).
    // ADM-1448: a camera's program (Track, In zone, Time in zone, Line counter, Count, Stays, Only every, Schedule window,
    // Raise event, Outputs, Motion) runs on each frame; Alert people and Camera device run only in the event workflow.
    // ADM-1448 Phase 2: the model steps, the drawings, Blur, Object removed and Left behind run on each frame too; Record
    // clip only in the event workflow. ADM-1448 Phase 3: Custom code (frame) runs on each frame, in its stream's sandbox.
    // ADM-1490: Action recognition, Speed and direction, Heatmap and paths, Steady detections and Aggregate over time too.
    // ADM-1491..1493: the safety, measuring, inspecting, world and device steps, Sensor reading, Only on change and
    // Rate limiter run on each frame too; Save sensor reading and Compliance report only in an event workflow.
    expect(frame).toEqual(['action.frame_code', 'action.modbus', 'action.mqtt', 'action.opcua', 'action.ptz_follow', 'data.sensor',
      'data.set_variable', 'data.sql', 'data.table', 'logic.aggregate', 'logic.array_aggregator', 'logic.condition', 'logic.foreach',
      'logic.iterator', 'logic.only_changed', 'logic.only_every', 'logic.rate_limit', 'logic.router', 'logic.schedule_window',
      'logic.stays', 'logic.text_aggregator', 'output.frame', 'trigger.frame', 'vision.action', 'vision.ask', 'vision.attributes',
      'vision.behaviour', 'vision.blur', 'vision.classify', 'vision.consensus', 'vision.content_safety', 'vision.count', 'vision.crop',
      'vision.depth', 'vision.distance', 'vision.draw', 'vision.draw_keypoints', 'vision.draw_labels', 'vision.draw_masks',
      'vision.draw_shapes', 'vision.enhance', 'vision.event', 'vision.evidence', 'vision.faces', 'vision.feeding', 'vision.filter', 'vision.find_like',
      'vision.find_similar', 'vision.floor_map', 'vision.gaze', 'vision.geo', 'vision.heatmap', 'vision.inspect', 'vision.keypoints',
      'vision.left_behind', 'vision.line_counter', 'vision.measure', 'vision.model', 'vision.motion', 'vision.object_removed',
      'vision.overlap', 'vision.ppe', 'vision.read_codes', 'vision.read_text', 'vision.reid', 'vision.rows', 'vision.scene_change',
      'vision.slice', 'vision.sounds', 'vision.speed', 'vision.stabilize', 'vision.tampering', 'vision.time_in_zone', 'vision.track',
      'vision.write_text', 'vision.zone'])
    expect(wfDef('action.alert').frameMode).toBe(false)
    expect(wfDef('action.record_clip').frameMode).toBe(false)
    expect(wfDef('action.camera_device').frameMode).toBe(false)
    const json = fresh()
    delete json.steps.find((s) => s.type === 'vision.draw').frame_mode
    setStepRegistry(json)
    expect(wfDef('vision.draw').frameMode).toBe(false)
  })

  it('keeps the For-each inner-step rule in one place: the five actions and the four vision steps it knew; a frame only its own', () => {
    expect(wfForeachInnerTypes().map((t) => t.value).sort()).toEqual(['action.channel', 'action.http', 'action.subworkflow', 'action.tool',
      'agent.run', 'vision.crop', 'vision.draw', 'vision.filter', 'vision.model'])
    expect(wfForeachInnerTypes({ frame: true }).map((t) => t.value)).toEqual(['vision.model', 'vision.filter', 'vision.crop', 'vision.draw'])
    expect(wfForeachInnerTypes()[0]).toEqual({ value: 'agent.run', label: 'AI Agent' })   // the registry's order and names
    expect(wfForeachInner('llm.call')).toBe(false)
    expect(wfForeachInner('logic.condition', { frame: true })).toBe(false)
    expect(wfForeachInner('no.such_step')).toBe(false)
    // The engine's list is fixed (compile.py LEGACY_FOREACH_INNER): a vision step added since is never offered (ADM-1448).
    for (const t of ['vision.track', 'vision.zone', 'vision.event', 'output.frame']) expect(wfForeachInner(t, { frame: true }), t).toBe(false)
  })

  it('every step type of the server has its own Lucide icon written here, so the icon is bundled (ADM-1342)', () => {
    const source = readFileSync(fileURLToPath(new URL('./wfNodeDefinitions.js', import.meta.url)), 'utf8')
    for (const s of fixture.steps) {
      expect(WF_ICONS[s.type], s.type).toBeTruthy()
      expect(hasLucide(wfIcon(s.type)), `${s.type}: ${wfIcon(s.type)}`).toBe(true)
      expect(source.includes(`'${WF_ICONS[s.type]}'`), s.type).toBe(true)
    }
    for (const c of Object.values(WF_CATEGORIES)) expect(hasLucide(c.icon)).toBe(true)
  })

  it('a type the server adds without an icon here is drawn with its category\'s icon', () => {
    const json = fresh()
    json.steps.push({ ...json.steps.find((s) => s.type === 'vision.draw'), type: 'vision.new_thing' })
    setStepRegistry(json)
    expect(wfIcon('vision.new_thing')).toBe(WF_CATEGORIES.vision.icon)
  })

  it('refuses an answer it cannot read, and keeps what it had', () => {
    for (const bad of [null, {}, { steps: [] }, { steps: [{ category: 'logic' }] }, { steps: [{ type: 'x.y', category: 'unknown' }] }]) {
      expect(() => setStepRegistry(bad)).toThrow()
      expect(wfDef('logic.delay')).toBeTruthy()
      expect(stepRegistryReady()).toBe(true)
    }
  })
})

describe('showIf is data', () => {
  it('shows a field while the data field equals the value, or one of the values', () => {
    expect(wfFieldShown({ key: 'a' }, {})).toBe(true)
    expect(wfFieldShown({ key: 'a', showIf: null }, {})).toBe(true)
    expect(wfFieldShown({ key: 'a', showIf: { kind: 'slack' } }, { kind: 'slack' })).toBe(true)
    expect(wfFieldShown({ key: 'a', showIf: { kind: 'slack' } }, { kind: 'email' })).toBe(false)
    expect(wfFieldShown({ key: 'a', showIf: { kind: ['slack', 'email'] } }, { kind: 'email' })).toBe(true)
    expect(wfFieldShown({ key: 'a', showIf: { kind: ['slack', 'email'] } }, {})).toBe(false)
    const channel = wfFields('action.channel').find((f) => f.key === 'slack_channel')
    expect(wfFieldShown(channel, { kind: 'slack' })).toBe(true)
    expect(wfFieldShown(channel, { kind: 'log' })).toBe(false)
  })
})

describe('loading it once per page session', () => {
  beforeEach(() => { resetStepRegistry(); resetStepRegistryLoad(); apiMock.getWorkflowStepTypes.mockReset() })

  it('reads it once, and every caller shares the one read', async () => {
    apiMock.getWorkflowStepTypes.mockResolvedValue({ data: fresh() })
    await Promise.all([loadStepRegistry(), loadStepRegistry()])
    await loadStepRegistry()
    expect(apiMock.getWorkflowStepTypes).toHaveBeenCalledTimes(1)
    expect(wfDef('vision.model').label).toBe('Find objects')
  })

  it('a failed read is said in words and not kept: the next call asks again (no bundled copy)', async () => {
    apiMock.getWorkflowStepTypes.mockRejectedValueOnce({ response: { status: 503, data: { error: 'The step list is not available.' } } })
    await expect(loadStepRegistry()).rejects.toThrow('The step list is not available.')
    expect(stepRegistryReady()).toBe(false)
    expect(WF_TYPES).toHaveLength(0)
    apiMock.getWorkflowStepTypes.mockRejectedValueOnce(new Error('Network Error'))
    await expect(loadStepRegistry()).rejects.toThrow('Check your connection')
    apiMock.getWorkflowStepTypes.mockResolvedValueOnce({ data: { steps: 'nope' } })
    await expect(loadStepRegistry()).rejects.toThrow('a shape this page does not read')
    apiMock.getWorkflowStepTypes.mockResolvedValueOnce({ data: fresh() })
    await expect(loadStepRegistry()).resolves.toBe(true)
    expect(apiMock.getWorkflowStepTypes).toHaveBeenCalledTimes(4)
  })
})

describe('the ADM-1413 steps (plan §9.1)', () => {
  it('each new step type has a Lucide icon that exists', () => {
    for (const t of ['logic.router', 'logic.iterator', 'logic.array_aggregator', 'logic.text_aggregator', 'data.set_variable', 'action.webhook_response']) {
      expect(hasLucide(WF_ICONS[t])).toBe(true)
    }
  })

  it("a Router's outputs are its route ids in order, then fallback while it is on (registry branches: routes)", () => {
    const data = { routes: [{ id: 'route_2' }, { id: 'route_1' }], fallback: true }
    expect(routerHandles(data)).toEqual(['route_2', 'route_1', 'fallback'])
    expect(wfBranchHandles('logic.router', { ...data, fallback: false })).toEqual(['route_2', 'route_1'])
    expect(wfBranchHandles('logic.router', {})).toEqual([])
    setStepRegistry({ ...fresh(), steps: [...fresh().steps, { type: 'logic.router', category: 'logic', label: 'Router', branches: 'routes' }] })
    expect(wfDef('logic.router')).toMatchObject({ branchesFrom: 'routes', branches: [], icon: 'lucide:git-fork' })
  })
})
