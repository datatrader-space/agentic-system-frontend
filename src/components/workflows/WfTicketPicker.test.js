// @vitest-environment jsdom
// ADM-1581: the Run of a ticket-triggered workflow asks which ticket: a search, the list, Load more, a typed key, and
// "Test without a ticket" for a test.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'

const api = vi.hoisted(() => ({ workflowGraphTickets: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))

import WfTicketPicker from './WfTicketPicker.vue'

const GRAPH = '00000000-0000-4000-8000-000000000086'
const tick = async () => { await flushPromises(); await nextTick() }
const qa = (sel) => [...document.body.querySelectorAll(sel)]
const button = (text) => qa('button').find((b) => b.textContent.trim() === text)
let wrapper

function open(props = {}) {
  wrapper = mount(WfTicketPicker, { attachTo: document.body, props: { open: true, graphId: GRAPH, provider: 'jira', nodeId: 'jt', ...props } })
  return wrapper
}

beforeEach(() => {
  api.workflowGraphTickets.mockReset()
  api.workflowGraphTickets.mockResolvedValue({ data: { tickets: [
    { key: 'AUT-25', title: 'Login fails', status: 'To Do', labels: ['automius'] },
    { key: 'AUT-24', title: 'Dark mode', status: 'Needs Info', labels: [] },
  ], next_cursor: 'p2' } })
})
afterEach(() => { wrapper?.unmount(); document.body.innerHTML = '' })

describe('WfTicketPicker', () => {
  it('lists the tickets of the trigger and runs on the one picked', async () => {
    open()
    await tick()
    expect(api.workflowGraphTickets).toHaveBeenCalledWith(GRAPH, { q: '', node: 'jt' })
    expect(document.body.textContent).toContain('Run on a Jira ticket')
    expect(qa('[role="radio"]').map((b) => b.textContent)).toEqual([expect.stringContaining('AUT-25'), expect.stringContaining('AUT-24')])
    qa('[role="radio"]')[0].click()
    await tick()
    expect(qa('[role="radio"]')[0].getAttribute('aria-checked')).toBe('true')
    button('Run on AUT-25').click()
    await tick()
    expect(wrapper.emitted('pick')).toEqual([['AUT-25']])
  })

  it('loads the next page once per key', async () => {
    open()
    await tick()
    api.workflowGraphTickets.mockResolvedValueOnce({ data: { tickets: [{ key: 'AUT-24', title: 'Dark mode' }, { key: 'AUT-9', title: 'Old' }], next_cursor: '' } })
    button('Load more').click()
    await tick()
    expect(api.workflowGraphTickets).toHaveBeenLastCalledWith(GRAPH, { q: '', node: 'jt', cursor: 'p2' })
    expect(qa('[role="radio"]')).toHaveLength(3)
    expect(button('Load more')).toBeUndefined()
  })

  it('searches what is typed and can start on a typed key', async () => {
    vi.useFakeTimers()
    try {
      open()
      await tick()
      api.workflowGraphTickets.mockResolvedValueOnce({ data: { tickets: [], next_cursor: '' } })
      const input = document.body.querySelector('input[type="search"]')
      input.value = 'AUT-99'
      input.dispatchEvent(new Event('input'))
      await vi.advanceTimersByTimeAsync(300)
      await tick()
      expect(api.workflowGraphTickets).toHaveBeenLastCalledWith(GRAPH, { q: 'AUT-99', node: 'jt' })
      expect(document.body.textContent).toContain('You can still start on AUT-99')
      button('Run on AUT-99').click()
      await tick()
      expect(wrapper.emitted('pick')).toEqual([['AUT-99']])
    } finally {
      vi.useRealTimers()
    }
  })

  it("says the server's sentence when the tickets cannot be read", async () => {
    api.workflowGraphTickets.mockRejectedValueOnce({ response: { status: 400, data: { error: 'Connect Jira first.' } } })
    open()
    await tick()
    expect(document.body.querySelector('[role="alert"]').textContent).toBe('Connect Jira first.')
    expect(button('Start run').disabled).toBe(true)
  })

  it('a test may run without a ticket; a real run may not', async () => {
    open({ dryRun: true, provider: 'github' })
    await tick()
    expect(api.workflowGraphTickets).toHaveBeenCalledWith(GRAPH, { q: '', node: 'jt', dry_run: 1 })
    expect(document.body.textContent).toContain('Test on a GitHub issue')
    button('Test without an issue').click()
    await tick()
    expect(wrapper.emitted('without')).toHaveLength(1)
    wrapper.unmount()
    open()
    await tick()
    expect(qa('button').some((b) => /without/.test(b.textContent))).toBe(false)
  })
})
