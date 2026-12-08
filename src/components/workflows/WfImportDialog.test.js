// @vitest-environment jsdom
// ADM-1487: Import (the workflows page and the builder) takes a file or pasted JSON of AADML, n8n, Make.com or Zapier,
// shows the server's preview (the format found and every step's result) and only then creates or replaces the draft.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import WfImportDialog from './WfImportDialog.vue'

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

const REPORT = {
  direction: 'import', platform: 'n8n',
  counts: { mapped: 2, partial: 1, needs_setup: 1, steps: 4, expressions_converted: 3, expressions_kept: 1 },
  steps: [
    { source_id: '1', source_name: 'Webhook', source_type: 'n8n-nodes-base.webhook', status: 'mapped', step_id: 'webhook', step_type: 'trigger.webhook', reason: '' },
    { source_id: '2', source_name: 'Create Jira issue', source_type: 'n8n-nodes-base.jira', status: 'partial', step_id: 'jira', step_type: 'action.tool', reason: 'Jira "create issue" is your action JIRA_CREATE_ISSUE.' },
    { source_id: '3', source_name: 'Is urgent?', source_type: 'n8n-nodes-base.if', status: 'mapped', step_id: 'if', step_type: 'logic.router', reason: '' },
    { source_id: '4', source_name: 'Hash reply', source_type: 'n8n-nodes-base.crypto', status: 'needs_setup', step_id: 'hash', step_type: 'action.needs_setup', reason: 'no AADML step yet' },
  ],
  expressions: [{ step_id: 'jira', source_name: 'Create Jira issue', field: 'data.url', original: '{{ $json.a.toUpperCase() }}', converted: null, status: 'kept', reason: 'not a plain reference' }],
  notes: ['Credentials and account connections are never imported.'],
}
const PREVIEW = { format: 'n8n', format_label: 'n8n', name: 'Support triage', graph: { nodes: [{ id: 'webhook' }], edges: [] }, report: REPORT, valid: false }

function fakeApi(over = {}) {
  return {
    importWorkflowGraph: vi.fn(async (fd) => (fd.get('confirm') === 'true'
      ? { data: { id: '00000000-0000-4000-8000-000000000042', name: fd.get('name'), import_report: REPORT } }
      : { data: PREVIEW })),
    ...over,
  }
}
async function mountDialog(props = {}) {
  wrapper = mount(WfImportDialog, { attachTo: document.body, props: { open: true, api: fakeApi(), ...props } })
  await flushPromises()
}
const q = (s) => document.body.querySelector(s)
const qa = (s) => [...document.body.querySelectorAll(s)]
const button = (t) => qa('button').find((b) => b.textContent.trim() === t)
async function pastePreview(text = '{"nodes": [], "connections": {}}') {
  qa('input[type="radio"]').find((r) => r.value === 'paste').click()
  await nextTick()
  const ta = q('textarea')
  ta.value = text
  ta.dispatchEvent(new Event('input'))
  await nextTick()
  button('Preview').click()
  await flushPromises()
}

describe('WfImportDialog', () => {
  it('previews pasted JSON (sent as a file, nothing made) and shows the format and every step', async () => {
    const api = fakeApi()
    await mountDialog({ api })
    expect(button('Preview').disabled).toBe(true)
    await pastePreview()
    const fd = api.importWorkflowGraph.mock.calls[0][0]
    expect(fd).toBeInstanceOf(FormData)
    expect(fd.get('format')).toBe('auto')
    expect(fd.get('confirm')).toBeNull()
    expect(await fd.get('file').text()).toBe('{"nodes": [], "connections": {}}')
    expect(q('.wfi-found').textContent).toContain('n8n workflow')
    expect(q('.wfi-found').textContent).toContain('detected')
    expect(qa('.wir-count').map((c) => c.textContent.trim())).toEqual(['2 mapped', '1 partly mapped', '1 need setup'])
    expect(qa('.wir-step').map((s) => s.querySelector('.wir-step__name').textContent)).toEqual(['Webhook', 'Create Jira issue', 'Is urgent?', 'Hash reply'])
    const setup = qa('.wir-step.is-needs_setup')
    expect(setup).toHaveLength(1)
    expect(setup[0].textContent).toContain('Needs setup')
    expect(q('.wfi-warn').textContent).toContain('1 step needs setting up')
    expect(q('.wir-more').textContent).toContain('1 expression kept as written')
    expect(q('input[type="text"]').value).toBe('Support triage')
  })

  it('the filter narrows the list to the steps to check', async () => {
    await mountDialog()
    await pastePreview()
    qa('input[type="radio"]').find((r) => r.value === 'needs_setup').click()
    await nextTick()
    expect(qa('.wir-step').map((s) => s.querySelector('.wir-step__name').textContent)).toEqual(['Hash reply'])
  })

  it('Create makes the workflow with confirm and the name, and says so', async () => {
    const api = fakeApi()
    await mountDialog({ api })
    await pastePreview()
    const name = q('input[type="text"]')
    name.value = 'Triage copy'
    name.dispatchEvent(new Event('input'))
    await nextTick()
    button('Create workflow').click()
    await flushPromises()
    const fd = api.importWorkflowGraph.mock.calls[1][0]
    expect(fd.get('confirm')).toBe('true')
    expect(fd.get('name')).toBe('Triage copy')
    expect(wrapper.emitted('created')[0][0]).toMatchObject({ id: '00000000-0000-4000-8000-000000000042', name: 'Triage copy' })
    expect(wrapper.emitted('update:open')).toEqual([[false]])
  })

  it('in the builder the preview replaces the draft and nothing is created', async () => {
    const api = fakeApi()
    await mountDialog({ api, mode: 'replace' })
    await pastePreview()
    button('Replace the draft').click()
    await flushPromises()
    expect(api.importWorkflowGraph).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('apply')[0][0]).toMatchObject({ graph: PREVIEW.graph, format: 'n8n' })
  })

  it("an uploaded file is sent as it is, with the format chosen", async () => {
    const api = fakeApi()
    await mountDialog({ api })
    const input = q('input[type="file"]')
    const file = new File(['{"flow": []}'], 'order.blueprint.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { value: [file] })
    input.dispatchEvent(new Event('change'))
    const select = q('select')
    select.value = 'make'
    select.dispatchEvent(new Event('change'))
    await nextTick()
    expect(q('.wfi-drop__text').textContent).toBe('order.blueprint.json')
    button('Preview').click()
    await flushPromises()
    const fd = api.importWorkflowGraph.mock.calls[0][0]
    expect(fd.get('format')).toBe('make')
    expect(fd.get('file').name).toBe('order.blueprint.json')
  })

  it("a refused file shows the server's sentence and stays on the first step", async () => {
    const api = fakeApi({ importWorkflowGraph: vi.fn(async () => { throw { response: { status: 400, data: { error: 'This is not valid JSON: Expecting value.', code: 'invalid_json' } } } }) })
    await mountDialog({ api })
    await pastePreview('{nope')
    expect(q('[role="alert"]').textContent).toBe('This is not valid JSON: Expecting value.')
    expect(button('Preview')).toBeTruthy()
    expect(wrapper.emitted('created')).toBeUndefined()
  })

  it('a Zapier file with several Zaps asks which one, and previews the one chosen', async () => {
    const zap = { ...PREVIEW, format: 'zapier', zaps: [{ index: 0, title: 'Leads', steps: 4 }, { index: 1, title: 'Invoices', steps: 3 }] }
    const api = fakeApi({ importWorkflowGraph: vi.fn(async () => ({ data: zap })) })
    await mountDialog({ api })
    await pastePreview()
    const select = qa('select').find((s) => s.textContent.includes('Invoices'))
    expect(select).toBeTruthy()
    select.value = '1'
    select.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(api.importWorkflowGraph.mock.calls[1][0].get('zap')).toBe('1')
  })
})
