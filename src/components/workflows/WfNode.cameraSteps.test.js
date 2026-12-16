// @vitest-environment jsdom
// ADM-1448 (CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.3, §10.4): a camera's program on the canvas. Each new step has
// its own icon and category colour; Stays / absent (true / false), Only every (pass / wait) and Schedule window
// (inside / outside) always draw their two outputs, each with its + that picks on that branch; each card says in one
// line what the step does, and "Needs setup" until its key settings are set.
import { describe, it, expect, vi } from 'vitest'
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { wfBranchHandles, wfCategory, wfDef, wfIcon, wfPaletteItems } from '@/config/wfNodeDefinitions'
import { nodeConfigPreview, nodeIsConfigured } from '@/utils/wfNodeView'
import { nodeBadge } from './wfNodeData'
import { connectOps } from './wfPickerItems'

vi.mock('@xyflow/vue', () => ({
  Handle: { name: 'Handle', props: ['id', 'type', 'position', 'isConnectable'], render() { return h('span', { class: ['vf-handle', `vf-handle--${this.type}`], 'data-handle': this.id ?? '' }) } },
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
  NodeToolbar: { name: 'NodeToolbar', render() { return null } },
}))
vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', props: ['icon'], render() { return h('i', { 'data-icon': this.icon }) } } }))

const { default: WfNode } = await import('./WfNode.vue')
const { WF_CANVAS } = await import('./wfCanvasContext')
// The people an Alert names are named by their user UUIDs (ADM-1452).
const PERSON_A = '00000000-0000-4000-8000-000000000005'
const PERSON_B = '00000000-0000-4000-8000-000000000006'

function ctxWith() {
  return {
    nodeView: () => ({ state: 'configured', issue: '', error: '', mark: null, hunk: null, ghost: false, readOnly: false, running: false, connected: new Set() }),
    edgeView: () => ({}), singleSelected: () => false,
    open: vi.fn(), pick: vi.fn(), testUntil: vi.fn(), rename: vi.fn(), duplicate: vi.fn(), remove: vi.fn(), toggleOff: vi.fn(), accept: vi.fn(), reject: vi.fn(),
  }
}
const card = (props) => { const ctx = ctxWith(); return { w: mount(WfNode, { props: { id: 'n1', ...props }, global: { provide: { [WF_CANVAS]: ctx } } }), ctx } }
const sources = (w) => w.findAll('.vf-handle--source').map((x) => x.attributes('data-handle'))

const NEW_STEPS = {
  'vision.track': ['vision', 'lucide:locate-fixed'],
  'vision.zone': ['vision', 'lucide:square-dashed'],
  'vision.time_in_zone': ['vision', 'lucide:hourglass'],
  'vision.line_counter': ['vision', 'lucide:arrow-left-right'],
  'vision.count': ['vision', 'lucide:hash'],
  'logic.stays': ['logic', 'lucide:timer-reset'],
  'logic.only_every': ['logic', 'lucide:repeat-1'],
  'logic.schedule_window': ['logic', 'lucide:calendar-clock'],
  'vision.event': ['vision', 'lucide:siren'],
  'output.frame': ['vision', 'lucide:file-output'],
  'action.alert': ['action', 'lucide:bell-ring'],
  'action.camera_device': ['action', 'lucide:power'],
}

describe('the camera steps in the builder', () => {
  it('each has its category, its own icon and a place in the picker', () => {
    const palette = wfPaletteItems().map((p) => p.type)
    for (const [type, [category, icon]] of Object.entries(NEW_STEPS)) {
      expect(wfCategory(type), type).toBe(category)
      expect(wfIcon(type), type).toBe(icon)
      expect(palette, type).toContain(type)
    }
  })

  it('Stays, Only every and Schedule window always route by their two named outputs', () => {
    expect(wfBranchHandles('logic.stays', {})).toEqual(['true', 'false'])
    expect(wfBranchHandles('logic.only_every', {})).toEqual(['pass', 'wait'])
    expect(wfBranchHandles('logic.schedule_window', { operation: 'anything' })).toEqual(['inside', 'outside'])
    expect(wfBranchHandles('vision.zone', {})).toEqual([])
    expect(wfBranchHandles('data.table', { operation: 'insert' })).toEqual([])  // still only while it is Exists
  })

  it.each([
    ['logic.stays', ['true', 'false']],
    ['logic.only_every', ['pass', 'wait']],
    ['logic.schedule_window', ['inside', 'outside']],
  ])('%s draws its outputs on the card, each labelled, each with its +', async (type, branches) => {
    const { w, ctx } = card({ type, data: {} })
    expect(sources(w)).toEqual(branches)
    expect(w.findAll('.wf-h-label').map((x) => x.text())).toEqual(branches)
    // Each output has its own look (the stylesheet's wf-h--<branch>), not a Router's shared route look.
    expect(w.findAll('.vf-handle--source').map((x) => x.classes().filter((c) => /^wf-h--/.test(c) && c !== 'wf-h--out'))).toEqual(branches.map((b) => [`wf-h--${b}`]))
    const title = wfDef(type).label
    await w.get(`button[aria-label="Add a step on the ${branches[1]} branch of ${title}"]`).trigger('click')
    expect(ctx.pick).toHaveBeenCalledWith({ mode: 'from', source: { nodeId: 'n1', handle: branches[1] } })
  })

  it('a step added after one connects onward from its first output', () => {
    const into = connectOps({ mode: 'into', target: { nodeId: 'h1', handle: null } }, { id: 'w1', type: 'logic.only_every', data: { seconds: 5 } }, [])
    expect(into.find((o) => o.op === 'add_edge').edge).toMatchObject({ source: 'w1', target: 'h1', sourceHandle: 'pass' })
  })

  it('a step needs its key settings before it is ready', () => {
    const zone = { name: 'Bay', points: [[0, 0], [1, 0], [1, 1]], anchor: 'bottom' }
    expect(nodeIsConfigured('vision.zone', { detections: '{{nodes.find.output.detections}}', zone: { ...zone, points: [[0, 0], [1, 1]] } })).toBe(false)
    expect(nodeIsConfigured('vision.zone', { detections: '{{nodes.find.output.detections}}', zone })).toBe(true)
    expect(nodeIsConfigured('vision.line_counter', { detections: 'd', line: { name: 'Door', points: [[0, 0], [1, 1]] } })).toBe(true)
    expect(nodeIsConfigured('vision.line_counter', { detections: 'd', line: { name: 'Door', points: [[0, 0], [1, 1], [0, 1]] } })).toBe(false)
    expect(nodeIsConfigured('logic.stays', { condition: { match: 'all', filters: [{ left: '', op: 'eq', right: '' }] }, seconds: 5 })).toBe(false)
    expect(nodeIsConfigured('logic.stays', { condition: { match: 'all', filters: [{ left: '{{x}}', op: 'eq', right: '1' }] }, seconds: 5 })).toBe(true)
    expect(nodeIsConfigured('logic.schedule_window', { days: [], start: '09:00', end: '18:00' })).toBe(false)
    expect(nodeIsConfigured('vision.event', { name: '' })).toBe(false)
    expect(nodeIsConfigured('vision.event', { name: 'intrusion' })).toBe(true)
    expect(nodeIsConfigured('action.alert', { who: 'members', members: '' })).toBe(false)
    expect(nodeIsConfigured('action.alert', { who: 'members', members: PERSON_A })).toBe(true)
    expect(nodeIsConfigured('action.alert', { who: 'managers' })).toBe(true)
    expect(nodeIsConfigured('vision.motion', { image: '{{trigger.image}}', zone: null })).toBe(true)
    expect(nodeIsConfigured('vision.motion', { image: '{{trigger.image}}', zone: { name: 'Door', points: [[0, 0], [1, 1]] } })).toBe(false)
    expect(nodeIsConfigured('action.camera_device', { endpoint: null })).toBe(false)
    expect(nodeBadge('action.camera_device', { endpoint: null })).toEqual({ text: 'Needs setup', needsSetup: true })
  })

  it('says what each does in one line', () => {
    expect(nodeConfigPreview('vision.zone', { zone: { name: 'Bay' }, keep: 'all' })).toBe('in Bay · Every object (mark the ones inside)')
    expect(nodeConfigPreview('vision.time_in_zone', { zone: { name: 'Bay' }, min_seconds: 30 })).toBe('in Bay · at least 30s')
    expect(nodeConfigPreview('vision.line_counter', { line: { name: 'Door' } })).toBe('across Door')
    expect(nodeConfigPreview('logic.stays', { mode: 'absent', seconds: 600 })).toBe('absent 600s')
    expect(nodeConfigPreview('logic.only_every', { seconds: 5, per_track: true })).toBe('once every 5s per object')
    expect(nodeConfigPreview('logic.schedule_window', { start: '09:00', end: '18:00', tz: 'UTC' })).toBe('09:00–18:00 UTC')
    expect(nodeConfigPreview('vision.event', { name: 'intrusion' })).toBe('"intrusion"')
    expect(nodeConfigPreview('action.alert', { who: 'members', members: `${PERSON_A}, ${PERSON_B}`, critical: true })).toBe('2 people · critical')
    expect(nodeConfigPreview('vision.motion', { sensitivity: 'high', zone: null })).toBe('High (small movement too) · whole picture')
    expect(nodeConfigPreview('action.alert', { who: 'managers' })).toBe('The camera managers')
  })
})

// ADM-1490 (CAMERA_WORKFLOW_STEPS_PLAN.md Phase 1): Action recognition, Speed and direction, Heatmap and paths, Steady
// detections and Aggregate over time.
describe('the Phase 1 analytics steps in the builder', () => {
  const PHASE1 = {
    'vision.action': ['vision', 'lucide:footprints'],
    'vision.speed': ['vision', 'lucide:gauge'],
    'vision.heatmap': ['vision', 'lucide:flame'],
    'vision.stabilize': ['vision', 'lucide:anchor'],
    'logic.aggregate': ['logic', 'lucide:sigma'],
  }

  it('each has its category, its own icon and a place in the picker', () => {
    const palette = wfPaletteItems().map((i) => i.type)
    for (const [type, [category, icon]] of Object.entries(PHASE1)) {
      expect(wfCategory(type)).toBe(category)
      expect(wfIcon(type)).toBe(icon)
      expect(palette).toContain(type)
      expect(wfDef(type).frameMode).toBe(true)
    }
  })

  it('Aggregate over time routes by closed (a window ended) and open', () => {
    expect(wfBranchHandles('logic.aggregate', {})).toEqual(['closed', 'open'])
    const { w } = card({ type: 'logic.aggregate', data: { values: [{ name: 'people', value: '{{x}}', op: 'unique' }], window: 'hour' } })
    expect(sources(w)).toEqual(['closed', 'open'])
  })

  it('a step needs its key settings before it is ready', () => {
    expect(nodeIsConfigured('vision.speed', { detections: '' })).toBe(false)
    expect(nodeIsConfigured('vision.speed', { detections: '{{nodes.track.output.detections}}' })).toBe(true)
    // ADM-1490: a road area once started needs its four corners and its width and length.
    const ROAD = { name: 'Road', points: [[0.1, 0.9], [0.9, 0.9], [0.6, 0.3], [0.4, 0.3]] }
    const det = '{{nodes.track.output.detections}}'
    expect(nodeIsConfigured('vision.speed', { detections: det, road: null })).toBe(true)
    expect(nodeIsConfigured('vision.speed', { detections: det, road: { name: 'Road', points: [] } })).toBe(false)
    expect(nodeIsConfigured('vision.speed', { detections: det, road: ROAD, road_width: 7 })).toBe(false)
    expect(nodeIsConfigured('vision.speed', { detections: det, road: ROAD, road_width: 7, road_length: 20 })).toBe(true)
    expect(nodeIsConfigured('vision.heatmap', { detections: 'd' })).toBe(true)
    expect(nodeIsConfigured('vision.stabilize', { detections: '' })).toBe(false)
    expect(nodeIsConfigured('vision.action', { detections: 'd', actions: 'walking' })).toBe(false)
    expect(nodeIsConfigured('vision.action', { detections: 'd', actions: 'walking, falling' })).toBe(true)
    expect(nodeIsConfigured('logic.aggregate', { values: [] })).toBe(false)
    expect(nodeIsConfigured('logic.aggregate', { values: [{ name: 'people', value: '' }] })).toBe(false)
    expect(nodeIsConfigured('logic.aggregate', { values: [{ name: 'people', value: '{{nodes.track.output.detections}}' }] })).toBe(true)
  })

  it('says what each does in one line', () => {
    expect(nodeConfigPreview('vision.action', { actions: 'walking, falling', alert_on: 'falling' })).toBe('alert on falling')
    expect(nodeConfigPreview('vision.action', { actions: 'walking, falling', alert_on: '' })).toBe('walking, falling')
    expect(nodeConfigPreview('vision.speed', { metres_across: 30, too_fast: 40, direction: 90 })).toBe('km/h · too fast > 40 · right way 90°')
    expect(nodeConfigPreview('vision.speed', {})).toBe('%/s')
    expect(nodeConfigPreview('vision.speed', { road: { name: 'Road', points: [] }, too_fast: 50 })).toBe('km/h · road area · too fast > 50')
    expect(nodeConfigPreview('vision.heatmap', { show: 'paths' })).toBe('Paths only')
    expect(nodeConfigPreview('vision.stabilize', { appear_frames: 3, hold_seconds: 1 })).toBe('seen 3 frames · hold 1s')
    expect(nodeConfigPreview('logic.aggregate', { window: 'hour', values: [{ name: 'people' }, { name: 'per_zone' }] })).toBe('Each hour · people, per_zone')
  })
})

// ADM-1491..1493 (CAMERA_WORKFLOW_STEPS_PLAN.md Phases 2 to 4).
describe('the Phase 2 to 4 steps in the builder', () => {
  const STEPS = {
    'vision.distance': ['vision', 'lucide:ruler'], 'vision.overlap': ['vision', 'lucide:layers'],
    'vision.ppe': ['vision', 'lucide:hard-hat'], 'vision.tampering': ['vision', 'lucide:camera-off'],
    'vision.behaviour': ['vision', 'lucide:fish'], 'vision.reid': ['vision', 'lucide:fingerprint'],
    'vision.content_safety': ['vision', 'lucide:shield-alert'], 'vision.inspect': ['vision', 'lucide:microscope'],
    'vision.slice': ['vision', 'lucide:grid-3x3'], 'vision.find_similar': ['vision', 'lucide:search-check'],
    'vision.attributes': ['vision', 'lucide:palette'], 'vision.depth': ['vision', 'lucide:mountain'],
    'vision.evidence': ['vision', 'lucide:file-check-2'], 'vision.measure': ['vision', 'lucide:ruler-dimension-line'],
    'vision.feeding': ['vision', 'lucide:utensils'], 'vision.scene_change': ['vision', 'lucide:git-compare'],
    'vision.consensus': ['vision', 'lucide:combine'], 'vision.rows': ['vision', 'lucide:rows-3'],
    'vision.gaze': ['vision', 'lucide:eye'], 'vision.enhance': ['vision', 'lucide:wand-sparkles'],
    'vision.floor_map': ['vision', 'lucide:map'], 'vision.geo': ['vision', 'lucide:map-pin'],
    'logic.only_changed': ['logic', 'lucide:filter'], 'logic.rate_limit': ['logic', 'lucide:timer'],
    'action.mqtt': ['action', 'lucide:radio-tower'], 'action.modbus': ['action', 'lucide:cpu'], 'action.opcua': ['action', 'lucide:factory'],
    'action.ptz_follow': ['action', 'lucide:move'], 'action.sensor_save': ['action', 'lucide:thermometer'],
    'data.sensor': ['data', 'lucide:gauge-circle'], 'action.report': ['action', 'lucide:file-spreadsheet'],
  }

  it('each has its category, its own icon and a place in the picker', () => {
    const palette = wfPaletteItems().map((i) => i.type)
    for (const [type, [category, icon]] of Object.entries(STEPS)) {
      expect(wfCategory(type), type).toBe(category)
      expect(wfIcon(type), type).toBe(icon)
      expect(palette, type).toContain(type)
    }
  })

  it('the deciding steps route by their two named outputs', () => {
    expect(wfBranchHandles('vision.tampering', {})).toEqual(['tampered', 'ok'])
    expect(wfBranchHandles('vision.content_safety', {})).toEqual(['unsafe', 'safe'])
    expect(wfBranchHandles('vision.feeding', {})).toEqual(['stop', 'feed'])
    expect(wfBranchHandles('vision.scene_change', {})).toEqual(['changed', 'same'])
    expect(wfBranchHandles('logic.only_changed', {})).toEqual(['changed', 'same'])
    expect(wfBranchHandles('logic.rate_limit', {})).toEqual(['pass', 'wait'])
  })

  it('a step needs its key settings before it is ready, and says what it does', () => {
    expect(nodeIsConfigured('vision.ppe', { detections: 'd', required: '' })).toBe(false)
    expect(nodeIsConfigured('vision.ppe', { detections: 'd', required: 'helmet, vest' })).toBe(true)
    expect(nodeIsConfigured('vision.reid', { detections: 'd', model: '' })).toBe(false)
    expect(nodeIsConfigured('vision.measure', { detections: 'd', scale: 'metres', metres_across: 3 })).toBe(true)
    expect(nodeIsConfigured('vision.measure', { detections: 'd', scale: 'reference', reference_class: 'marker' })).toBe(false)
    expect(nodeIsConfigured('vision.consensus', { sources: [{ detections: 'a' }] })).toBe(false)
    expect(nodeIsConfigured('vision.consensus', { sources: [{ detections: 'a' }, { detections: 'b' }] })).toBe(true)
    expect(nodeIsConfigured('action.modbus', { host: '192.168.1.5', address: 12 })).toBe(true)
    expect(nodeIsConfigured('action.report', { table: '', to: 'a@b.c' })).toBe(false)
    expect(nodeConfigPreview('vision.ppe', { required: 'helmet, vest' })).toBe('must wear helmet, vest')
    expect(nodeConfigPreview('vision.inspect', { find: 'adult female lice' })).toBe('find adult female lice')
    expect(nodeConfigPreview('logic.rate_limit', { times: 4, seconds: 3600 })).toBe('at most 4 in 3600s')
    expect(nodeConfigPreview('action.modbus', { kind: 'coil', address: 12 })).toBe('coil 12')
  })
})
