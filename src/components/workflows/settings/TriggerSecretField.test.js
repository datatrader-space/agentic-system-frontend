// @vitest-environment jsdom
// ADM-1399: a Webhook / Connector trigger's signing secret, which every request must be signed with, is shown to the
// workflow's owner only, and can be rotated after a confirmation.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { h } from 'vue'

const api = vi.hoisted(() => ({ getWorkflowTriggerSecret: vi.fn(), rotateWorkflowTriggerSecret: vi.fn() }))
const confirmMock = vi.hoisted(() => vi.fn())
vi.mock('@/services/api', () => ({ default: api }))
vi.mock('@/composables/useConfirm', () => ({ confirm: confirmMock }))

import TriggerSecretField from './TriggerSecretField.vue'
import { editorHarness, HARNESS_WORKFLOW_ID } from '../wfNodeModal.testHarness'

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null })
beforeEach(() => {
  vi.clearAllMocks()
  api.getWorkflowTriggerSecret.mockResolvedValue({ data: { secret: 'shh-1' } })
  api.rotateWorkflowTriggerSecret.mockResolvedValue({ data: { secret: 'shh-2' } })
})

function mountField({ role = 'owner', path = '/api/workflow-graph-hooks/tok/' } = {}) {
  const ctx = editorHarness({ nodeId: 'hook', nodes: [{ id: 'hook', type: 'trigger.webhook', data: {} }],
                              render: () => h(TriggerSecretField, { path }) })
  ctx.doc.meta.myRole = role
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const button = (name) => wrapper.findAll('button').find((b) => b.text().includes(name))

describe('TriggerSecretField', () => {
  it('hides the secret until the owner presses Show, then offers Copy and Hide', async () => {
    mountField()
    expect(wrapper.text()).not.toContain('shh-1')
    await button('Show').trigger('click')
    await flushPromises()
    expect(api.getWorkflowTriggerSecret).toHaveBeenCalledWith(HARNESS_WORKFLOW_ID, 'hook')
    expect(wrapper.text()).toContain('shh-1')
    await button('Hide').trigger('click')
    expect(wrapper.text()).not.toContain('shh-1')
  })

  it('rotates only after the person confirms', async () => {
    mountField()
    confirmMock.mockResolvedValueOnce(false)
    await button('Rotate').trigger('click')
    await flushPromises()
    expect(api.rotateWorkflowTriggerSecret).not.toHaveBeenCalled()
    confirmMock.mockResolvedValueOnce(true)
    await button('Rotate').trigger('click')
    await flushPromises()
    expect(api.rotateWorkflowTriggerSecret).toHaveBeenCalledWith(HARNESS_WORKFLOW_ID, 'hook')
    expect(wrapper.text()).toContain('shh-2')
    expect(wrapper.text()).toContain('The old secret no longer works')
  })

  it('is not offered to anyone but the owner, nor before the first save', () => {
    mountField({ role: 'editor' })
    expect(wrapper.text()).toContain("Only the workflow's owner")
    expect(button('Show')).toBeUndefined()
    wrapper.unmount()
    mountField({ path: '' })
    expect(wrapper.text()).toContain('Save the workflow')
  })

  it("says the server's reason when the secret cannot be shown", async () => {
    api.getWorkflowTriggerSecret.mockRejectedValueOnce({ response: { data: { error: 'Request was throttled.' } } })
    mountField()
    await button('Show').trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toBe('Request was throttled.')
  })
})
