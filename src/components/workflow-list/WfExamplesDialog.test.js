// @vitest-environment jsdom
// "Start from an example" gallery (ADM-1448 Phase 4): groups, each example's workflows and steps by name, the
// requires checklist, the read-only preview with "What to set after you copy it", and Use this example (one copy at a
// time, the server's words on a failure, copied() with the made workflows).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import source from './WfExamplesDialog.vue?raw'
import gallerySource from './WfExamplesGallery.vue?raw'

const api = vi.hoisted(() => ({ getWorkflowExamples: vi.fn(), getWorkflowExample: vi.fn(), copyWorkflowExample: vi.fn() }))
const registry = vi.hoisted(() => ({ loadStepRegistry: vi.fn(() => Promise.resolve(true)) }))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('../../config/wfStepRegistry', () => registry)
vi.mock('../../config/wfNodeDefinitions', () => ({
  wfDef: (t) => ({ 'data.table': { label: 'Data table', fields: [{ key: 'table', title: 'Table' }] } }[t] || null),
  wfIcon: () => 'lucide:box',
}))

import WfExamplesDialog from './WfExamplesDialog.vue'

const tick = async () => { await flushPromises(); await nextTick(); await new Promise((r) => setTimeout(r, 0)); await nextTick() }

const CATALOG = [
  { key: 'restricted-area', name: 'Restricted area', description: 'Someone in a zone after hours.', group: 'Security',
    requires: { zone: 'Redraw the zone over your camera.', table: 'Pick the Data table to write to.' },
    workflows: [
      { role: 'frame', name: 'Restricted area - intrusion', description: '', steps: ['Each camera frame', 'Find objects', 'Raise event'], node_count: 3 },
      { role: 'event', name: 'Intrusion - verify and alert', description: '', steps: ['Camera event', 'Data table'], node_count: 2 },
    ] },
  { key: 'detect-and-draw', name: 'Detect and draw', description: 'Find objects and draw them.', group: 'Getting started',
    requires: {}, workflows: [{ role: 'frame', name: 'Detect and draw', description: '', steps: ['Each camera frame', 'Find objects'], node_count: 2 }] },
]
const DETAIL = {
  ...CATALOG[0],
  workflows: [
    { ...CATALOG[0].workflows[0], graph: { nodes: [
      { id: 'frame', type: 'trigger.frame', position: { x: 0, y: 120 } },
      { id: 'raise', type: 'vision.raise', position: { x: 608, y: 120 } },
      { id: 'find', type: 'vision.model', position: { x: 304, y: 120 } },
    ], edges: [] }, to_set: [] },
    { ...CATALOG[0].workflows[1], graph: { nodes: [
      { id: 'ev', type: 'trigger.training.stream_event', position: { x: 0, y: 120 } },
      { id: 'log', type: 'data.table', position: { x: 304, y: 120 } },
    ], edges: [] }, to_set: [{ node: 'log', field: 'table', need: 'table' }] },
  ],
}

let wrapper
function mountDialog(props = {}) {
  wrapper = mount(WfExamplesDialog, { attachTo: document.body, props: { open: true, ...props } })
  return wrapper
}
const dialog = () => document.body.querySelector('[role="dialog"]')
const btn = (text) => [...dialog().querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent.trim()) === text)

beforeEach(() => {
  vi.clearAllMocks()
  api.getWorkflowExamples.mockResolvedValue({ data: { examples: CATALOG } })
  api.getWorkflowExample.mockResolvedValue({ data: { example: DETAIL } })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

describe('WfExamplesDialog — the gallery', () => {
  it('lists the examples by group, in the server group order, with their workflows and steps by name', async () => {
    mountDialog()
    await tick()
    expect(api.getWorkflowExamples).toHaveBeenCalledTimes(1)
    const groups = [...dialog().querySelectorAll('.wfx-group__title')].map((h) => h.textContent.trim())
    expect(groups).toEqual(['Getting started', 'Security'])
    const card = [...dialog().querySelectorAll('.wfx-card')].find((c) => c.textContent.includes('Restricted area'))
    expect(card.textContent).toContain('Makes 2 workflows')
    const rows = [...card.querySelectorAll('.wfx-wfs__row')]
    expect(rows[0].querySelector('.wfx-role').textContent).toBe('Each camera frame')
    expect(rows[1].querySelector('.wfx-role').textContent).toBe('On the event')
    expect([...rows[0].querySelectorAll('.wfx-steps li')].map((l) => l.textContent)).toEqual(['Each camera frame', 'Find objects', 'Raise event'])
    expect([...card.querySelectorAll('.wfx-req li')].map((l) => l.textContent.trim()))
      .toEqual(['Redraw the zone over your camera.', 'Pick the Data table to write to.'])
    const ready = [...dialog().querySelectorAll('.wfx-card')].find((c) => c.textContent.includes('Detect and draw'))
    expect(ready.textContent).toContain('Nothing to set: it runs as it is.')
  })

  it('a failed load says so in the server words, with Try again', async () => {
    api.getWorkflowExamples.mockRejectedValueOnce({ response: { status: 500, data: { error: 'Examples are down.' } } })
    mountDialog()
    await tick()
    expect(dialog().querySelector('[role="alert"]').textContent).toContain('Examples are down.')
    btn('Try again').click()
    await tick()
    expect(dialog().querySelectorAll('.wfx-card')).toHaveLength(2)
  })

  it('says when there are no examples', async () => {
    api.getWorkflowExamples.mockResolvedValueOnce({ data: { examples: [] } })
    mountDialog()
    await tick()
    expect(dialog().textContent).toContain('No examples are available yet.')
  })
})

describe('WfExamplesDialog — preview', () => {
  it('shows each workflow steps in layout order, read-only, and what to set after the copy', async () => {
    mountDialog()
    await tick()
    btn('Preview Restricted area').click()
    await tick()
    expect(api.getWorkflowExample).toHaveBeenCalledWith('restricted-area')
    expect(registry.loadStepRegistry).toHaveBeenCalled()
    const sections = [...dialog().querySelectorAll('.wfx-wf')]
    expect([...sections[0].querySelectorAll('.wfx-pv-step__label')].map((s) => s.textContent))
      .toEqual(['Each camera frame', 'Find objects', 'Raise event'])
    expect(sections[1].textContent).toContain('What to set after you copy it')
    expect(sections[1].querySelector('.wfx-toset li').textContent.trim()).toBe('Data table, Table: Pick the Data table to write to.')
    expect(sections[1].querySelector('.wfx-chip--wait').textContent).toBe('Set after copying')
    // Nothing on the preview edits the graph: no input, select or textarea.
    expect(dialog().querySelectorAll('input, select, textarea')).toHaveLength(0)
    btn('All examples').click()
    await tick()
    expect(dialog().querySelectorAll('.wfx-card')).toHaveLength(2)
  })
})

describe('WfExamplesDialog — Use this example', () => {
  it('copies once, disables every Use button while copying, and emits the made workflows', async () => {
    let resolve
    api.copyWorkflowExample.mockImplementationOnce(() => new Promise((r) => { resolve = r }))
    const w = mountDialog()
    await tick()
    btn('Use the example Restricted area').click()
    btn('Use the example Restricted area').click()
    await nextTick()
    expect(api.copyWorkflowExample).toHaveBeenCalledTimes(1)
    expect(btn('Use the example Restricted area').disabled).toBe(true)
    expect(btn('Use the example Restricted area').textContent.trim()).toBe('Copying…')
    expect(btn('Use the example Detect and draw').disabled).toBe(true)
    expect(dialog().querySelector('[aria-live="polite"]').textContent).toBe('Copying the example…')
    resolve({ data: { workflows: [{ id: 'a1', name: 'Restricted area - intrusion' }, { id: 'b2', name: 'Intrusion - verify and alert' }], requires: {} } })
    await tick()
    const [payload] = w.emitted('copied')[0]
    expect(payload.example.key).toBe('restricted-area')
    expect(payload.workflows.map((x) => x.id)).toEqual(['a1', 'b2'])
    expect(btn('Use the example Detect and draw').disabled).toBe(false)
  })

  it('a role that cannot make workflows sees the server 403 sentence, and nothing is emitted', async () => {
    const said = 'Your role in this workspace cannot make workflows. Ask an owner or an editor to copy the example, or to give you the editor role.'
    api.copyWorkflowExample.mockRejectedValueOnce({ response: { status: 403, data: { error: said, code: 'forbidden_role' } } })
    const w = mountDialog()
    await tick()
    btn('Use the example Detect and draw').click()
    await tick()
    expect(dialog().querySelector('[role="alert"]').textContent).toBe(said)
    expect(w.emitted('copied')).toBeUndefined()
  })

  it('emits the frame workflow first, whatever order the server sends (each row names its role)', async () => {
    api.copyWorkflowExample.mockResolvedValueOnce({ data: { workflows: [
      { id: 'e1', name: 'Intrusion - verify and alert', role: 'event' }, { id: 'f1', name: 'Restricted area - intrusion', role: 'frame' },
    ] } })
    const w = mountDialog()
    await tick()
    btn('Use the example Restricted area').click()
    await tick()
    expect(w.emitted('copied')[0][0].workflows.map((x) => x.id)).toEqual(['f1', 'e1'])
  })

  it('no copy starts while the page is making a workflow another way', async () => {
    mountDialog({ busy: true })
    await tick()
    expect(btn('Use the example Detect and draw').disabled).toBe(true)
  })

  it('the preview footer copies too', async () => {
    api.copyWorkflowExample.mockResolvedValueOnce({ data: { workflows: [{ id: 'a1', name: 'x' }] } })
    const w = mountDialog()
    await tick()
    btn('Preview Restricted area').click()
    await tick()
    btn('Use this example').click()
    await tick()
    expect(api.copyWorkflowExample).toHaveBeenCalledWith('restricted-area')
    expect(w.emitted('copied')).toHaveLength(1)
  })

  it('uses the app dialog, never a native one, and says "notification", never "notice"', () => {
    expect(source).toMatch(/<AppDialog/)
    expect(source).toMatch(/<WfExamplesGallery/)
    for (const s of [source, gallerySource]) {
      expect(s).not.toMatch(/window\.(alert|confirm|prompt)|<dialog/)
      expect(s.toLowerCase()).not.toContain('notice')
    }
  })
})
