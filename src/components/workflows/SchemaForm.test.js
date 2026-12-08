// @vitest-environment jsdom
// SchemaForm in the step window (ADM-1333, ADM-1413): a change goes into the window's draft, and Save writes the
// draft as ONE history entry; fields are in Required / Settings / Optional sections with a Map switch on text fields;
// F5: an enum keeps its declared type, and a number's min/max are enforced with an inline error.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { resetVisionModels } from './settings/visionModels'
import { h } from 'vue'
import SchemaForm from './SchemaForm.vue'
import { wfFields } from '@/config/wfNodeDefinitions'
import { editorHarness, HARNESS_WORKFLOW_ID } from './wfNodeModal.testHarness'

const apiMock = vi.hoisted(() => ({ get: vi.fn(), getMediaRoutes: vi.fn(), getWorkflowVisionModels: vi.fn() }))
vi.mock('@/services/api', () => ({ default: apiMock }))
// Workflows and scripts are named by their UUIDs (ADM-1452).
const GRAPH_BILLING = '00000000-0000-4000-8000-000000000041'
const GRAPH_REPORTS = '00000000-0000-4000-8000-000000000042'
const GRAPH_GONE = '00000000-0000-4000-8000-000000000099'
const SCRIPT_BLUR = '00000000-0000-4000-8000-000000000003'
const SCRIPT_COUNT = '00000000-0000-4000-8000-000000000004'

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; resetVisionModels(); apiMock.getWorkflowVisionModels.mockReset() })

function mountForm(node, options = {}) {
  const ctx = editorHarness({
    nodeId: node.id, nodes: [node], ...options,
    render: () => h(SchemaForm, { fields: options.fields || wfFields(node.type), derive: options.derive || null }),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
// What the fields show and wrote: the saved data with the window's draft over it.
const data = (ctx) => ctx.editor.data.value
const saved = (ctx) => ctx.doc.nodes.value[0].data

describe('SchemaForm', () => {
  it('typing goes into the draft; Save writes ONE history entry, and the node is never changed in place', async () => {
    const original = { method: 'GET', url: '' }
    const ctx = mountForm({ id: 'call', type: 'action.http', data: original })
    const url = wrapper.findAll('input').find((i) => i.attributes('placeholder') === 'https://…')
    await url.trigger('focus')
    for (const v of ['h', 'ht', 'https://a.example']) { url.element.value = v; await url.trigger('input') }
    await url.trigger('blur')
    expect(data(ctx).url).toBe('https://a.example')
    expect(saved(ctx).url).toBe('')
    expect(ctx.history.past.value).toHaveLength(0)
    expect(ctx.save()).toBe(true)
    expect(saved(ctx).url).toBe('https://a.example')
    expect(original.url).toBe('')
    expect(ctx.history.past.value).toHaveLength(1)
    expect(ctx.history.past.value[0].ops).toEqual([{ op: 'update_node', id: 'call', data: { url: 'https://a.example' } }])
    ctx.history.undo()
    expect(saved(ctx).url).toBe('')
  })

  it('every field has a label tied to its control', () => {
    mountForm({ id: 'call', type: 'action.http', data: { method: 'GET', url: '' } })
    expect(wrapper.findAll('label.fs-title').length).toBeGreaterThan(0)
    for (const label of wrapper.findAll('label.fs-title')) {
      expect(document.getElementById(label.attributes('for'))).not.toBeNull()
    }
  })

  it('F5: an enum saves its DECLARED value, the workflow id itself, never the index of its option', async () => {
    const ctx = mountForm(
      { id: 'sub', type: 'action.subworkflow', data: { graph_id: null } },
      { graphs: [{ id: GRAPH_BILLING, name: 'Billing' }, { id: GRAPH_REPORTS, name: 'Reports' }], derive: (key, value) => (key === 'graph_id' ? { graph_name: value === GRAPH_REPORTS ? 'Reports' : '' } : null) },
    )
    const select = wrapper.get('select')
    await select.setValue('1')
    expect(data(ctx).graph_id).toBe(GRAPH_REPORTS)
    expect(data(ctx).graph_id).not.toBe('1')
    expect(data(ctx).graph_name).toBe('Reports')
    ctx.save()
    expect(saved(ctx)).toMatchObject({ graph_id: GRAPH_REPORTS, graph_name: 'Reports' })
    expect(ctx.history.past.value).toHaveLength(1)
  })

  it('F5: a saved enum value the list no longer offers stays selected and is marked', () => {
    mountForm({ id: 'sub', type: 'action.subworkflow', data: { graph_id: GRAPH_GONE } }, { graphs: [{ id: GRAPH_BILLING, name: 'Billing' }] })
    expect(wrapper.get('select').element.value).toBe('saved')
    expect(wrapper.get('select').text()).toContain(`Saved: ${GRAPH_GONE} (no longer in the list)`)
  })

  it('F5: a number is saved as a number; a value past max is refused with an inline error and not saved', async () => {
    const fields = [{ key: 'retries', type: 'number', min: 0, max: 60, title: 'Attempts' }]
    const ctx = mountForm({ id: 'wait', type: 'logic.delay', data: { retries: 5 } }, { fields })
    const input = wrapper.get('input[type="number"]')
    input.element.value = '30'
    await input.trigger('input')
    expect(data(ctx).retries).toBe(30)
    input.element.value = '600'
    await input.trigger('input')
    expect(data(ctx).retries).toBe(30)
    expect(wrapper.get('[role="alert"]').text()).toBe('Attempts must be 60 or less.')
    expect(input.attributes('aria-invalid')).toBe('true')
    input.element.value = '-2'
    await input.trigger('input')
    expect(wrapper.get('[role="alert"]').text()).toContain('must be 0 or more')
    expect(data(ctx).retries).toBe(30)
  })

  it('a delay has no upper bound: the engine waits a long delay durably', async () => {
    const ctx = mountForm({ id: 'wait', type: 'logic.delay', data: { seconds: 5 } })
    const input = wrapper.get('input[type="number"]')
    input.element.value = '3600'
    await input.trigger('input')
    expect(data(ctx).seconds).toBe(3600)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('A longer delay pauses the run')
  })

  it('key/value rows are added, edited and removed in the draft; Save is one entry', async () => {
    const ctx = mountForm({ id: 'start', type: 'trigger.manual', data: {} })
    await wrapper.get('.sf-add').trigger('click')
    expect(data(ctx).inputs).toEqual([{ key: '', type: 'text', default: '', required: false }])
    const key = wrapper.get('input[aria-label="Inputs 1: key"]')
    await key.trigger('focus')
    key.element.value = 'city'
    await key.trigger('input')
    await key.trigger('blur')
    expect(data(ctx).inputs).toEqual([{ key: 'city', type: 'text', default: '', required: false }])
    await wrapper.get('button[aria-label="Remove Inputs 1"]').trigger('click')
    expect(data(ctx).inputs).toEqual([])
    expect(ctx.history.past.value).toHaveLength(0)
    ctx.save()
    expect(ctx.history.past.value).toHaveLength(1)
    expect(saved(ctx).inputs).toEqual([])
  })

  it("a manual input's type is a select (Text or Image); a row saved before it reads as Text (ADM-1351)", async () => {
    const ctx = mountForm({ id: 'start', type: 'trigger.manual', data: { inputs: [{ key: 'city', default: 'Oslo' }] } })
    const type = wrapper.get('select[aria-label="Inputs 1: type"]')
    expect(type.findAll('option').map((o) => o.text())).toEqual(['Text', 'Image'])
    expect(type.element.value).toBe('text')
    await type.setValue('image')
    expect(data(ctx).inputs).toEqual([{ key: 'city', type: 'image', default: 'Oslo' }])
    ctx.save()
    expect(ctx.history.past.value).toHaveLength(1)
  })

  it("a manual input can be marked Required: a checkbox column, off for a row saved before it (ADM-1466)", async () => {
    const ctx = mountForm({ id: 'start', type: 'trigger.manual', data: { inputs: [{ key: 'task', type: 'text', default: '' }] } })
    const box = wrapper.get('input[type="checkbox"][aria-label="Inputs 1: Required"]')
    expect(box.element.checked).toBe(false)
    expect(box.element.closest('label').textContent).toContain('Required')
    await box.setValue(true)
    expect(data(ctx).inputs).toEqual([{ key: 'task', type: 'text', default: '', required: true }])
    ctx.save()
    expect(saved(ctx).inputs[0].required).toBe(true)
    expect(ctx.history.past.value).toHaveLength(1)
    await wrapper.get('input[type="checkbox"][aria-label="Inputs 1: Required"]').setValue(false)
    expect(data(ctx).inputs[0].required).toBe(false)
  })

  it("showIf is data: a field shows while the step's field has the value (ADM-1351)", async () => {
    const ctx = mountForm({ id: 'send', type: 'action.channel', data: { kind: 'log', message: '' } })
    expect(wrapper.text()).not.toContain('Slack channel')
    ctx.history.run('kind', [{ op: 'update_node', id: 'send', data: { kind: 'slack' } }])
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('Slack channel')
    expect(wrapper.text()).not.toContain('Telegram chat id')
  })

  it("Find objects offers the workflow's vision models, read once per workflow (ADM-1351)", async () => {
    apiMock.getWorkflowVisionModels.mockResolvedValue({ data: { models: [{ value: 'sam3', label: 'SAM 3', kind: 'ready' }, { value: 'p:4', label: 'Shelf model', kind: 'project' }] } })
    const ctx = mountForm({ id: 'find', type: 'vision.model', data: { image: '', model: '', classes: '', threshold: null } })
    await flushPromises()
    expect(apiMock.getWorkflowVisionModels).toHaveBeenCalledWith(HARNESS_WORKFLOW_ID)
    const select = wrapper.findAll('select').find((s) => s.text().includes('SAM 3'))
    expect(select.findAll('option').map((o) => o.text())).toEqual(['Select a model…', 'SAM 3', 'Shelf model'])
    await select.setValue('1')
    expect(data(ctx).model).toBe('p:4')
    wrapper.unmount()
    mountForm({ id: 'find', type: 'vision.model', data: { model: 'p:4' } })
    await flushPromises()
    expect(apiMock.getWorkflowVisionModels).toHaveBeenCalledTimes(1)
  })

  it('a model list that failed to load says why and Retry asks again; the saved model is kept', async () => {
    apiMock.getWorkflowVisionModels.mockRejectedValueOnce({ response: { status: 503, data: { error: 'Training Data is not answering.' } } })
    const ctx = mountForm({ id: 'find', type: 'vision.model', data: { image: '{{trigger.photo}}', model: 'sam3' } })
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('Training Data is not answering.')
    expect(wrapper.text()).toContain('Saved: sam3 (no longer in the list)')
    apiMock.getWorkflowVisionModels.mockResolvedValueOnce({ data: { models: [{ value: 'sam3', label: 'SAM 3', kind: 'ready' }] } })
    await wrapper.get('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(data(ctx).model).toBe('sam3')
    expect(apiMock.getWorkflowVisionModels).toHaveBeenCalledTimes(2)
  })
})

describe('SchemaForm: a Model call with images (ADM-1351 phase 3)', () => {
  it('shows the Images field with its server help, and a second variable put in it is set apart with a comma', async () => {
    const ctx = mountForm({ id: 'think', type: 'llm.call', data: { prompt: 'Describe', images: '{{trigger.photo}}', output_mode: 'text' } })
    const images = wrapper.find('input[id$="-images"]')
    expect(images.exists()).toBe(true)
    expect(wrapper.text()).toContain('Images (optional)')
    expect(wrapper.text()).toContain('several separated by commas')
    images.element.focus()
    await images.trigger('focus')
    images.element.setSelectionRange(17, 17)
    await images.trigger('blur')
    expect(ctx.editor.insertIntoActive('{{nodes.crop.output.images}}')).toBe(true)
    await flushPromises()
    expect(data(ctx).images).toBe('{{trigger.photo}}, {{nodes.crop.output.images}}')
  })

  it('the Prompt is not a list: a variable goes in as it is', async () => {
    const ctx = mountForm({ id: 'think', type: 'llm.call', data: { prompt: 'Describe', images: '', output_mode: 'text' } })
    const ta = wrapper.find('textarea[id$="-prompt"]')
    ta.element.focus()
    await ta.trigger('focus')
    ta.element.setSelectionRange(8, 8)
    await ta.trigger('blur')
    expect(ctx.editor.insertIntoActive('{{trigger.text}}')).toBe(true)
    await flushPromises()
    expect(data(ctx).prompt).toBe('Describe{{trigger.text}}')
  })
})

describe('SchemaForm: Run script with images (ADM-1351 phase 4)', () => {
  it('offers the saved scripts and the optional Image, Images and Detections fields with their server help', async () => {
    const ctx = mountForm({ id: 'script', type: 'action.script', data: { script_id: null, image: '', images: '', detections: '' } },
      { scripts: [{ id: SCRIPT_BLUR, name: 'Blur faces' }, { id: SCRIPT_COUNT, file_path: 'tools/count.py' }] })
    const select = wrapper.get('select')
    expect(select.findAll('option').map((o) => o.text())).toEqual(expect.arrayContaining(['Blur faces', 'tools/count.py']))
    await select.setValue(String(select.findAll('option').findIndex((o) => o.text() === 'tools/count.py') - 1))
    expect(data(ctx).script_id).toBe(SCRIPT_COUNT)
    for (const key of ['image', 'images', 'detections']) expect(wrapper.find(`input[id$="-${key}"]`).exists()).toBe(true)
    expect(wrapper.text()).toContain('Image (optional)')
    expect(wrapper.text()).toContain('Detections (optional)')
    expect(wrapper.text()).toContain('../input/inputs.json')
  })

  it('Images takes a list: a second variable is set apart with a comma; Image is one image and is not', async () => {
    const ctx = mountForm({ id: 'script', type: 'action.script', data: { script_id: SCRIPT_BLUR, image: '', images: '{{nodes.crop.output.images}}', detections: '' } },
      { scripts: [{ id: SCRIPT_BLUR, name: 'Blur faces' }] })
    const images = wrapper.find('input[id$="-images"]')
    images.element.focus()
    await images.trigger('focus')
    images.element.setSelectionRange(29, 29)
    await images.trigger('blur')
    expect(ctx.editor.insertIntoActive('{{trigger.photo}}')).toBe(true)
    await flushPromises()
    expect(data(ctx).images).toBe('{{nodes.crop.output.images}}, {{trigger.photo}}')

    const image = wrapper.find('input[id$="-image"]')
    image.element.focus()
    await image.trigger('focus')
    await image.trigger('blur')
    expect(ctx.editor.insertIntoActive('{{trigger.photo}}')).toBe(true)
    await flushPromises()
    expect(data(ctx).image).toBe('{{trigger.photo}}')
  })
})

describe('SchemaForm: sections and the Map switch (ADM-1413 plan §4.3)', () => {
  const FIELDS = [
    { key: 'url', type: 'string', title: 'URL', required: true },
    { key: 'method', type: 'enum', title: 'Method', options: ['GET', 'POST'] },
    { key: 'note', type: 'string', title: 'Note (optional)' },
  ]
  const headings = () => wrapper.findAll('.sf-sec-btn').map((b) => b.text().replace(/\d+$/, '').trim())

  it('Required, Settings and Optional sections; required fields have a red star; Optional opens with advanced settings', async () => {
    const ctx = mountForm({ id: 'call', type: 'action.http', data: { url: '', method: 'GET' } }, { fields: FIELDS })
    expect(headings()).toEqual(['Required', 'Settings', 'Optional'])
    expect(wrapper.get('label[for$="-url"]').find('.fs-star').exists()).toBe(true)
    expect(wrapper.get('label[for$="-method"]').find('.fs-star').exists()).toBe(false)
    const optional = wrapper.findAll('.sf-sec-btn')[2]
    expect(optional.attributes('aria-expanded')).toBe('false')
    ctx.editor.advanced.value = true
    await flushPromises()
    expect(optional.attributes('aria-expanded')).toBe('true')
    await optional.trigger('click')
    expect(optional.attributes('aria-expanded')).toBe('false')
  })

  it('a finding that names a field is shown under it', async () => {
    const validation = { errors: [{ node_id: 'call', path: 'data.url', code: 'config.required', message: 'Give the URL.' }], warnings: [] }
    mountForm({ id: 'call', type: 'action.http', data: { url: '' } }, { fields: FIELDS, validation })
    const shell = wrapper.get('input[id$="-url"]').element.closest('.fs')
    expect(shell.querySelector('.fs-errs').textContent).toContain('Give the URL.')
  })

  it('Map on (the default) lets a text field take values from the mapping panel; off makes it a plain value', async () => {
    const ctx = mountForm({ id: 'call', type: 'action.http', data: { url: '' } }, { fields: FIELDS })
    const url = wrapper.get('input[id$="-url"]')
    await url.trigger('focus')
    expect(ctx.editor.mapOpen.value).toBe(true)
    expect(ctx.editor.activeField.value?.label).toBe('URL')
    ctx.editor.mapOpen.value = false
    const map = wrapper.get('input[aria-label="Map URL from earlier steps"]')
    expect(map.element.checked).toBe(true)
    await map.setValue(false)
    await wrapper.get('input[id$="-url"]').trigger('focus')
    expect(ctx.editor.mapOpen.value).toBe(false)
    expect(wrapper.get('input[id$="-url"]').element.closest('[data-mapped]').dataset.mapped).toBe('false')
  })
})
