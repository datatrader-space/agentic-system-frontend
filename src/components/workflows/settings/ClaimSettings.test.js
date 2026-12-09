// @vitest-environment jsdom
// ADM-1520: Claim once (logic.claim, backend plan §2): its registry fields, and its two outputs said in words with
// whether each is connected, from the real registry (the committed fixture, made from the backend's steps.py).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import ClaimSettings from './ClaimSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import { wfBranchHandles } from '@/config/wfNodeDefinitions'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountClaim(edges = []) {
  const ctx = editorHarness({
    nodeId: 'claim', nodes: [{ id: 'claim', type: 'logic.claim', data: { key: '{{trigger.issue.key}}', ttl_seconds: 86400 } }, { id: 'dev', type: 'agent.run', data: {} }],
    edges, render: () => h(ClaimSettings),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}

describe('ClaimSettings', () => {
  it("draws the registry's fields and saves an edit of the key", async () => {
    const ctx = mountClaim()
    expect(wrapper.text()).toContain('Key')
    expect(wrapper.text()).toContain('Claim lasts (seconds)')
    const key = wrapper.findAll('input, textarea').find((i) => i.element.value === '{{trigger.issue.key}}')
    await key.setValue('{{trigger.issue.id}}')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.key).toBe('{{trigger.issue.id}}')
  })

  it('names the two outputs, each said Connected or Not connected', () => {
    mountClaim([{ id: 'e', source: 'claim', target: 'dev', sourceHandle: 'claimed' }])
    const outs = wrapper.findAll('.cl-out').map((o) => o.text())
    expect(outs[0]).toContain('Claimed')
    expect(outs[0]).toContain('Connected')
    expect(outs[1]).toContain('Already claimed')
    expect(outs[1]).toContain('Not connected')
  })

  it('the card has the two branch handles the engine routes by', () => {
    expect(wfBranchHandles('logic.claim', {})).toEqual(['claimed', 'already_claimed'])
  })
})
