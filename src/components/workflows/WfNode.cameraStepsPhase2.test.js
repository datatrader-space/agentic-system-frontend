// @vitest-environment jsdom
// ADM-1448 Phase 2 (CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §11.2): the new camera steps on the canvas. Each is in the
// picker with its icon, label, sub and category; Ask a vision model (yes / no), Sounds heard (heard / quiet), Object
// removed (removed / none) and Left behind (left / none) always draw their two outputs, each with its +; each card says
// in one line what the step does, and "Needs setup" until its key settings are set.
import { describe, it, expect, vi } from 'vitest'
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { wfBranchHandles, wfCategory, wfDef, wfIcon, wfPaletteItems } from '@/config/wfNodeDefinitions'
import { nodeConfigPreview, nodeIsConfigured } from '@/utils/wfNodeView'

vi.mock('@xyflow/vue', () => ({
  Handle: { name: 'Handle', props: ['id', 'type', 'position', 'isConnectable'], render() { return h('span', { class: ['vf-handle', `vf-handle--${this.type}`], 'data-handle': this.id ?? '' }) } },
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
  NodeToolbar: { name: 'NodeToolbar', render() { return null } },
}))
vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', props: ['icon'], render() { return h('i', { 'data-icon': this.icon }) } } }))

const { default: WfNode } = await import('./WfNode.vue')
const { WF_CANVAS } = await import('./wfCanvasContext')
// A Training Data project is named by its UUID (ADM-1452); 2 is its model version.
const PROJECT = '00000000-0000-4000-8000-000000000004'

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
  'vision.classify': ['vision', 'lucide:tags', 'Classify'],
  'vision.ask': ['vision', 'lucide:message-circle-question', 'Ask a vision model'],
  'vision.read_text': ['vision', 'lucide:scan-text', 'Read text'],
  'vision.read_codes': ['vision', 'lucide:scan-barcode', 'Read codes'],
  'vision.faces': ['vision', 'lucide:scan-face', 'Recognise people'],
  'vision.sounds': ['vision', 'lucide:audio-lines', 'Sounds heard'],
  'vision.keypoints': ['vision', 'lucide:person-standing', 'Find keypoints'],
  'vision.draw_masks': ['vision', 'lucide:paint-bucket', 'Draw masks'],
  'vision.draw_labels': ['vision', 'lucide:tag', 'Draw labels'],
  'vision.draw_shapes': ['vision', 'lucide:shapes', 'Draw zones and lines'],
  'vision.draw_keypoints': ['vision', 'lucide:spline', 'Draw keypoints'],
  'vision.write_text': ['vision', 'lucide:type', 'Write text'],
  'vision.blur': ['vision', 'lucide:eye-off', 'Blur'],
  'vision.object_removed': ['vision', 'lucide:package-x', 'Object removed'],
  'vision.left_behind': ['vision', 'lucide:luggage', 'Left behind'],
  'action.record_clip': ['action', 'lucide:clapperboard', 'Record clip'],
}
const BRANCHING = [
  ['vision.ask', ['yes', 'no']],
  ['vision.sounds', ['heard', 'quiet']],
  ['vision.object_removed', ['removed', 'none']],
  ['vision.left_behind', ['left', 'none']],
]

describe('the Phase 2 camera steps in the builder', () => {
  it('each has its category, its own icon, its label and sub, and a place in the picker', () => {
    const palette = Object.fromEntries(wfPaletteItems().map((p) => [p.type, p]))
    for (const [type, [category, icon, label]] of Object.entries(NEW_STEPS)) {
      expect(wfCategory(type), type).toBe(category)
      expect(wfIcon(type), type).toBe(icon)
      expect(palette[type], type).toMatchObject({ icon, label })
      expect(palette[type].sub, type).toBeTruthy()
    }
  })

  it('the deciding steps always route by their two named outputs; the others have one plain output', () => {
    for (const [type, branches] of BRANCHING) expect(wfBranchHandles(type, {}), type).toEqual(branches)
    for (const type of ['vision.classify', 'vision.blur', 'vision.draw_labels', 'action.record_clip']) expect(wfBranchHandles(type, {}), type).toEqual([])
  })

  it.each(BRANCHING)('%s draws its outputs on the card, each labelled, each with its +', async (type, branches) => {
    const { w, ctx } = card({ type, data: {} })
    expect(sources(w)).toEqual(branches)
    expect(w.findAll('.wf-h-label').map((x) => x.text())).toEqual(branches)
    await w.get(`button[aria-label="Add a step on the ${branches[1]} branch of ${wfDef(type).label}"]`).trigger('click')
    expect(ctx.pick).toHaveBeenCalledWith({ mode: 'from', source: { nodeId: 'n1', handle: branches[1] } })
  })

  it('a step needs its key settings before it is ready', () => {
    const img = '{{trigger.image}}'
    const det = '{{nodes.find.output.detections}}'
    expect(nodeIsConfigured('vision.classify', { image: img, model: 'llm:qwen-vl', classes: 'full' })).toBe(false)   // a vision model needs 2 classes
    expect(nodeIsConfigured('vision.classify', { image: img, model: 'llm:qwen-vl', classes: 'full, empty' })).toBe(true)
    expect(nodeIsConfigured('vision.classify', { image: img, model: `project:${PROJECT}:2`, classes: '' })).toBe(true)
    expect(nodeIsConfigured('vision.ask', { image: img, prompt: '' })).toBe(false)
    expect(nodeIsConfigured('vision.ask', { image: img, prompt: 'Is anyone lying down?', answer: 'yes_no' })).toBe(true)
    expect(nodeIsConfigured('vision.keypoints', { image: img, model: '' })).toBe(false)
    expect(nodeIsConfigured('vision.sounds', {})).toBe(true)
    expect(nodeIsConfigured('vision.blur', { detections: '' })).toBe(false)
    expect(nodeIsConfigured('vision.object_removed', { detections: det, zone: { name: 'Desk', points: [] } })).toBe(false)
    expect(nodeIsConfigured('vision.object_removed', { detections: det, zone: { name: 'Desk', points: [[0, 0], [1, 0], [1, 1]] } })).toBe(true)
    expect(nodeIsConfigured('vision.left_behind', { detections: det, zone: null })).toBe(true)
    expect(nodeIsConfigured('vision.left_behind', { detections: det, zone: { name: 'Hall', points: [[0, 0]] } })).toBe(false)
    expect(nodeIsConfigured('action.record_clip', { event: '{{trigger.event}}' })).toBe(true)
  })

  it('says what each does in one line', () => {
    expect(nodeConfigPreview('vision.classify', { classes: 'full, half, empty' })).toBe('one of full, half, empty')
    expect(nodeConfigPreview('vision.ask', { answer: 'yes_no' })).toBe('Yes or no')
    expect(nodeConfigPreview('vision.read_text', { kind: 'plate' })).toBe('read number plates')
    expect(nodeConfigPreview('vision.read_codes', { formats: '' })).toBe('every code')
    expect(nodeConfigPreview('vision.sounds', { sounds: 'glass breaking, scream' })).toBe('glass breaking, scream')
    expect(nodeConfigPreview('vision.blur', { classes: 'face' })).toBe('blur face')
    expect(nodeConfigPreview('vision.write_text', { position: 'bottom_right' })).toBe('Bottom right')
    expect(nodeConfigPreview('vision.object_removed', { zone: { name: 'Desk' }, gone_seconds: 5 })).toBe('from Desk · gone 5s')
    expect(nodeConfigPreview('vision.left_behind', { zone: null, stay_seconds: 60 })).toBe('whole picture · alone 60s')
    expect(nodeConfigPreview('action.record_clip', { before_seconds: 10, after_seconds: 20 })).toBe('10s before · 20s after')
  })
})
