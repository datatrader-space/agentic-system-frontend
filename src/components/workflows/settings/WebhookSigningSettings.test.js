// @vitest-environment jsdom
// ADM-1520: a Webhook trigger signed by AADML or by Sentry (backend plan §7): Sentry asks for a secret variable and
// says how to point Sentry at the address; back to AADML, the Sentry secret goes with it.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import WebhookSigningSettings from './WebhookSigningSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))
let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountSigning(data = {}) {
  const ctx = editorHarness({
    nodeId: 'hook', nodes: [{ id: 'hook', type: 'trigger.webhook', data }],
    vars: { SENTRY_SECRET: { value: '', secret: true } }, render: () => h(WebhookSigningSettings),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}

describe('WebhookSigningSettings', () => {
  it('AADML by default, with no Sentry steps', () => {
    mountSigning()
    expect(wrapper.get('select').element.value).toBe('aadml')
    expect(wrapper.text()).not.toContain('Connect Sentry')
  })

  it('Sentry: saved as signing sentry, with its secret field and the five steps', async () => {
    const ctx = mountSigning()
    await wrapper.get('select').setValue('sentry')
    expect(wrapper.text()).toContain('Connect Sentry to this trigger')
    expect(wrapper.findAll('.ws-list li')).toHaveLength(5)
    expect(wrapper.text()).toContain("The Sentry integration's Client Secret")
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.signing).toBe('sentry')
  })

  it('back to AADML removes the Sentry secret variable', async () => {
    const ctx = mountSigning({ signing: 'sentry', secret_var: 'SENTRY_SECRET' })
    await wrapper.get('select').setValue('aadml')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data).toEqual({ signing: 'aadml' })
  })
})
