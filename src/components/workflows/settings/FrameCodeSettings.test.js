// @vitest-environment jsdom
// ADM-1448 Phase 3 (CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §3.2 Custom code, D8): the Custom code (frame) step window.
// It draws the registry's fields (the code in Run script's editor, the typed outputs rows), fills the step from an
// example (asking first when code is there, in the app's confirm dialog), shows which step to put before it, and
// shows what the code sees in a section that opens; the card says "Needs setup" until there is code.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'

const confirmMock = vi.hoisted(() => vi.fn())
vi.mock('@/composables/useConfirm', () => ({ confirm: confirmMock }))
vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

const { default: NodeSettings } = await import('./NodeSettings.vue')
const { editorHarness } = await import('../wfNodeModal.testHarness')
const { wfDefaultData, wfDef, WF_NODE_DEFS } = await import('@/config/wfNodeDefinitions')
const { nodeIsConfigured, nodeConfigPreview } = await import('@/utils/wfNodeView')
const { exampleValues } = await import('./frameCode')

const TYPE = 'action.frame_code'
let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; confirmMock.mockReset(); document.body.innerHTML = '' })

function mountStep(data = wfDefaultData(TYPE), { readOnly = false } = {}) {
  const ctx = editorHarness({ nodeId: 's', nodes: [{ id: 's', type: TYPE, data }], readOnly, render: () => h(NodeSettings, { tab: 'settings' }) })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  ctx.editor.advanced.value = true
  return ctx
}
const saved = (ctx) => { expect(ctx.save()).toBe(true); return ctx.doc.nodes.value[0].data }
const picker = () => wrapper.get('select[id$="-ex"]')

describe('the registry entry', () => {
  it('is a billable vision step that runs on frames, with no branches, its icon and two examples', () => {
    const d = WF_NODE_DEFS[TYPE]
    expect(d).toMatchObject({ category: 'vision', label: 'Custom code (frame)', billable: true, frameMode: true, icon: 'lucide:file-code-2' })
    expect(d.branches).toEqual([])
    expect(d.examples.map((e) => e.name)).toEqual(['safety_gear', 'fill_level'])
  })
})

describe('the step window', () => {
  it('draws every field of the registry, the code in a monospace editor and the outputs as typed rows', async () => {
    mountStep({ ...wfDefaultData(TYPE), outputs: [{ name: 'fill', kind: 'number' }] })
    await flushPromises()
    expect(wrapper.text()).not.toContain('has no settings the builder knows')
    for (const f of wfDef(TYPE).fields) expect(wrapper.text(), f.key).toContain(f.title)
    // An output row: a name and a kind of Number / Text / Yes / no / JSON.
    const kind = wrapper.get('select[aria-label="Outputs 1: kind"]')
    expect(kind.findAll('option').map((o) => o.text())).toEqual(['Number', 'Text', 'Yes / no', 'JSON'])
    expect(kind.element.value).toBe('number')
  })

  it('shows what the code sees in a closed section, in the registry\'s words, not under the editor', async () => {
    mountStep()
    await flushPromises()
    const how = wrapper.get('details.fc-how')
    expect(how.attributes('open')).toBeUndefined()
    expect(how.get('summary').text()).toBe('What your code sees and returns')
    const help = wfDef(TYPE).fields.find((f) => f.key === 'code').help
    expect(how.text()).toContain(help)
    expect(how.text()).toContain('what the code printed on this frame')
    // Said once: the section, not again under the code editor.
    expect(wrapper.text().split(help).length - 1).toBe(1)
  })

  it('fills code, outputs, values and the two switches from an example, and says which step goes before it', async () => {
    const ctx = mountStep()
    await flushPromises()
    await picker().setValue('fill_level')
    await flushPromises()
    expect(confirmMock).not.toHaveBeenCalled()       // no code yet: nothing to replace
    const ex = wfDef(TYPE).examples.find((e) => e.name === 'fill_level')
    expect(wrapper.text()).toContain(`Put before it: ${ex.detections}.`)
    const d = saved(ctx)
    expect(d.code).toBe(ex.code)
    expect(d.outputs).toEqual([{ name: 'lowest', kind: 'number' }, { name: 'under', kind: 'number' }])
    expect(d.values).toEqual([{ name: 'limit', value: '80' }])
    expect(d.returns_detections).toBe(true)
    expect(d.returns_image).toBe(false)
    // The registry's own rows are copied, never shared with the step.
    expect(d.outputs).not.toBe(ex.outputs)
  })

  it('asks before replacing code there is, and keeps it when the person says no', async () => {
    const ctx = mountStep({ ...wfDefaultData(TYPE), code: 'def process(frame):\n    return {}' })
    await flushPromises()
    confirmMock.mockResolvedValueOnce(false)
    await picker().setValue('safety_gear')
    await flushPromises()
    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(confirmMock.mock.calls[0][0]).toMatchObject({ title: 'Replace your code?', confirmText: 'Replace' })
    expect(picker().element.value).toBe('')
    expect(ctx.editor.data.value.code).toBe('def process(frame):\n    return {}')

    confirmMock.mockResolvedValueOnce(true)
    await picker().setValue('safety_gear')
    await flushPromises()
    const ex = wfDef(TYPE).examples.find((e) => e.name === 'safety_gear')
    const d = saved(ctx)
    expect(d.code).toBe(ex.code)
    expect(d.returns_image).toBe(true)
    expect(d.outputs.map((o) => o.name)).toEqual(['missing', 'people'])
  })

  it('cannot be filled by a viewer', async () => {
    mountStep(wfDefaultData(TYPE), { readOnly: true })
    await flushPromises()
    expect(picker().attributes('disabled')).toBeDefined()
  })
})

describe('the card', () => {
  it('needs setup until there is code, then shows the outputs and what else it returns', () => {
    const empty = wfDefaultData(TYPE)
    expect(nodeIsConfigured(TYPE, empty)).toBe(false)
    expect(nodeConfigPreview(TYPE, empty)).toBe('')
    expect(nodeIsConfigured(TYPE, { ...empty, code: '   ' })).toBe(false)
    const ex = wfDef(TYPE).examples.find((e) => e.name === 'safety_gear')
    const filled = { ...empty, ...exampleValues(ex) }
    expect(nodeIsConfigured(TYPE, filled)).toBe(true)
    expect(nodeConfigPreview(TYPE, filled)).toBe('Python code · missing, people · objects · picture')
    expect(nodeIsConfigured(TYPE, { ...filled, image: '' })).toBe(false)
  })
})
