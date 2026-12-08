// @vitest-environment jsdom
// Move to folder and Labels (ADM-1413 plan §10.2), on the agreed endpoints; a refusal shows the server's `error`.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import WfOrganizeDialog from './WfOrganizeDialog.vue'

vi.mock('@/composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })
// The workflow and its workspace are named by their UUIDs (ADM-1452).
const GRAPH = '00000000-0000-4000-8000-000000000009'
const WORKSPACE = '00000000-0000-4000-8000-000000000005'
const FOLDERS = [{ id: 'f-1', name: 'Sales' }, { id: 'f-2', name: 'Ops' }]
const LABELS = [{ id: 'l-1', name: 'Urgent', color: 'red' }, { id: 'l-2', name: 'Weekly', color: 'blue' }]
function fakeApi(over = {}) {
  return {
    getWorkflowFolders: vi.fn(async () => ({ data: { workspace: { id: WORKSPACE, name: 'Main' }, can_edit: true, folders: FOLDERS } })),
    moveWorkflowToFolder: vi.fn(async (id, folder) => ({ data: { folder: FOLDERS.find((f) => f.id === folder) || null } })),
    getWorkflowLabels: vi.fn(async () => ({ data: { can_edit: true, colors: ['red', 'blue'], labels: LABELS } })),
    setWorkflowLabels: vi.fn(async (id, labels) => ({ data: { labels: LABELS.filter((l) => labels.includes(l.id)) } })),
    ...over,
  }
}
async function mountDialog(mode, api, meta = {}) {
  const doc = { meta: reactive({ folder: null, labels: [], ...meta }) }
  wrapper = mount(WfOrganizeDialog, { attachTo: document.body, props: { open: true, mode, graphId: GRAPH, doc, api } })
  await flushPromises()
  return doc
}
const rows = () => [...document.body.querySelectorAll('.wfo-row')]
const button = (t) => [...document.body.querySelectorAll('button')].find((b) => b.textContent.trim() === t)

describe('WfOrganizeDialog', () => {
  it('Move to folder lists every folder and "No folder", and moves the workflow', async () => {
    const api = fakeApi()
    await mountDialog('folder', api, { folder: { id: 'f-1', name: 'Sales' } })
    expect(rows().map((r) => r.textContent.trim())).toEqual(['No folder', 'Sales', 'Ops'])
    expect(rows()[1].querySelector('input').checked).toBe(true)
    rows()[2].querySelector('input').click()
    button('OK').click()
    await flushPromises()
    expect(api.moveWorkflowToFolder).toHaveBeenCalledWith(GRAPH, 'f-2')
    expect(wrapper.emitted('saved')).toEqual([[{ folder: { id: 'f-2', name: 'Ops' } }]])
    expect(wrapper.emitted('update:open')).toEqual([[false]])
  })

  it('Labels ticks the saved ones and sets the new list', async () => {
    const api = fakeApi()
    await mountDialog('labels', api, { labels: [{ id: 'l-1', name: 'Urgent' }] })
    expect(rows()[0].querySelector('input').checked).toBe(true)
    rows()[0].querySelector('input').click()
    rows()[1].querySelector('input').click()
    button('OK').click()
    await flushPromises()
    expect(api.setWorkflowLabels).toHaveBeenCalledWith(GRAPH, ['l-2'])
    expect(wrapper.emitted('saved')).toEqual([[{ labels: [LABELS[1]] }]])
  })

  it("shows the server's error, and a person who may not edit sees the list only", async () => {
    const refused = fakeApi({ moveWorkflowToFolder: vi.fn(async () => { throw { response: { status: 403, data: { error: 'Only editors of this workspace can move workflows.', code: 'forbidden_role' } } } }) })
    await mountDialog('folder', refused)
    button('OK').click()
    await flushPromises()
    expect(document.body.querySelector('.wfo-err').textContent).toBe('Only editors of this workspace can move workflows.')
    wrapper.unmount(); document.body.innerHTML = ''
    await mountDialog('labels', fakeApi({ getWorkflowLabels: vi.fn(async () => ({ data: { can_edit: false, colors: [], labels: LABELS } })) }))
    expect(document.body.querySelector('fieldset.wfo-set').disabled).toBe(true)
    expect(button('OK')).toBeUndefined()
    expect(button('Close')).toBeTruthy()
  })
})
