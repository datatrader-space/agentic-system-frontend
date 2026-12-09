// @vitest-environment jsdom
// ADM-1520: "Retry from an earlier step" writes ONE retry connection per step (backend plan §4), each change its own
// undoable history entry; only the step itself or a step before it is offered, never the trigger.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import RetryEdgeSettings from './RetryEdgeSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

const NODES = [
  { id: 'start', type: 'trigger.manual', data: {} }, { id: 'dev', type: 'agent.run', data: { label: 'Develop' } },
  { id: 'qa', type: 'llm.call', data: { label: 'QA review' } }, { id: 'side', type: 'llm.call', data: { label: 'Side' } },
]
const EDGES = [{ id: 'e1', source: 'start', target: 'dev' }, { id: 'e2', source: 'dev', target: 'qa' }, { id: 'e3', source: 'start', target: 'side' }]
let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountRetry({ edges = EDGES, readOnly = false, nodeId = 'qa' } = {}) {
  const ctx = editorHarness({ nodeId, readOnly, nodes: NODES, edges, render: () => h(RetryEdgeSettings) })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const retryEdge = (ctx) => ctx.doc.edges.value.find((e) => e.type === 'retry')

describe('RetryEdgeSettings', () => {
  it('Add a retry goes back to the nearest step before, once on failure, as one undoable entry', async () => {
    const ctx = mountRetry()
    await wrapper.get('.rt-add').trigger('click')
    expect(retryEdge(ctx)).toEqual({ id: 'retry_qa_dev', source: 'qa', target: 'dev', type: 'retry', data: { max_retries: 1, when: 'failed' } })
    ctx.history.undo()
    expect(retryEdge(ctx)).toBeUndefined()
  })

  it('offers the step itself and the steps before it, never the trigger or a step on another branch', async () => {
    mountRetry({ edges: [...EDGES, { id: 'r', source: 'qa', target: 'dev', type: 'retry', data: { max_retries: 1, when: 'failed' } }] })
    const options = wrapper.get('select').findAll('option').map((o) => o.text())
    expect(options).toEqual(['Develop', 'This step (run it again)'])
  })

  it('sets at most 1 to 3 retries and when, and moves the target by removing and adding in one entry', async () => {
    const ctx = mountRetry({ edges: [...EDGES, { id: 'r', source: 'qa', target: 'dev', type: 'retry', data: { max_retries: 1, when: 'failed' } }] })
    const radios = wrapper.findAll('.rt-seg-btn')
    expect(radios.map((b) => b.text())).toEqual(['Once', '2 times', '3 times'])
    await radios[2].trigger('click')
    await wrapper.findAll('select')[1].setValue('contract_missed')
    expect(retryEdge(ctx).data).toEqual({ max_retries: 3, when: 'contract_missed' })
    await wrapper.findAll('select')[0].setValue('qa')
    expect(retryEdge(ctx)).toMatchObject({ id: 'retry_qa_qa', target: 'qa', data: { max_retries: 3, when: 'contract_missed' } })
    expect(ctx.doc.edges.value.filter((e) => e.type === 'retry')).toHaveLength(1)
    expect(wrapper.text()).toContain('attempt N of 4')
  })

  it('a retry whose target is no longer before the step says so; Remove takes it away', async () => {
    const ctx = mountRetry({ edges: [...EDGES, { id: 'r', source: 'qa', target: 'side', type: 'retry', data: { max_retries: 1, when: 'failed' } }] })
    expect(wrapper.text()).toContain('That step does not any more.')
    expect(wrapper.get('select').text()).toContain('Side (not before this step)')
    await wrapper.get('.rt-link').trigger('click')
    expect(retryEdge(ctx)).toBeUndefined()
  })

  it('a viewer changes nothing', () => {
    mountRetry({ readOnly: true })
    expect(wrapper.find('.rt-add').exists()).toBe(false)
  })
})
