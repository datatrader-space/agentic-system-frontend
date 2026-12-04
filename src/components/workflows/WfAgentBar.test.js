// @vitest-environment jsdom
// WfAgentBar (ADM-1333, plan §3.4; the AI side panel, ADM-1413 plan §10.1): THE ONE CHAT (owner, 2026-12-02). The panel
// builds no chat of its own: it draws the shared chat store with the main chat's ChatMessageList, HITLModal (inline),
// ChatTaskList and ChatComposer, puts this workflow's context on the store while the builder is open, takes the
// `workflow_proposal` frames through the store's surface hook, and gives the store back when the builder closes.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises, RouterLinkStub } from '@vue/test-utils'
import { reactive, ref, nextTick } from 'vue'

const store = vi.hoisted(() => ({ current: null }))
function makeStore(over = {}) {
  return reactive({
    messages: [], hitlRequests: [], todos: [], pendingAttachments: [], error: '', isBusy: false, isStreaming: false,
    latestTurnIsWork: false, connectionLost: false, conversationId: null, selectedAgentId: 'main-agent', repoId: 5,
    currentAgent: { agent_run_mode: 'manual' }, isSharedAgent: true, workflowContext: null, surfaceHandler: null,
    reset: vi.fn(function () { this.messages = []; this.conversationId = null }),
    setAgent: vi.fn(function (id) { this.selectedAgentId = String(id) }),
    ensureSuperAgent: vi.fn(async () => ({ id: 7, is_platform_super_agent: true })),
    openConversation: vi.fn(async function (id) { this.conversationId = String(id); this.messages = [{ id: 1, role: 'user' }] }),
    sendMessage: vi.fn(async () => true),
    stop: vi.fn(), reconnectNow: vi.fn(), respondHitl: vi.fn(), dismissHitl: vi.fn(), skipHitl: vi.fn(),
    addAttachments: vi.fn(), removeAttachment: vi.fn(),
    ...over,
  })
}
vi.mock('@/stores/useChatStore', () => ({ useChatStore: () => store.current }))

// The shared pieces are the main chat's own; here they are stand-ins that show they are the ones drawn.
const restoreDraft = vi.hoisted(() => vi.fn())
vi.mock('@/components/chat/ChatMessageList.vue', async () => {
  const { h, defineComponent } = await import('vue')
  return { default: defineComponent({ name: 'ChatMessageList', render() { return h('div', { 'data-test': 'shared-list' }, this.$slots['rail-pending']?.()) } }) }
})
vi.mock('@/components/chat/ChatComposer.vue', async () => {
  const { h, defineComponent } = await import('vue')
  return {
    default: defineComponent({
      name: 'ChatComposer', props: ['placeholder', 'streaming', 'agentId', 'isSharedAgent'], emits: ['send', 'stop'],
      setup(_p, { expose }) { expose({ restoreDraft }) },
      render() { return h('div', { 'data-test': 'shared-composer', 'data-placeholder': this.placeholder }) },
    }),
  }
})
vi.mock('@/components/chat/ChatTaskList.vue', async () => {
  const { h } = await import('vue')
  return { default: { name: 'ChatTaskList', props: ['todos', 'running', 'compact'], render() { return h('div', { 'data-test': 'shared-tasks' }) } } }
})
vi.mock('@/components/HITLModal.vue', async () => {
  const { h } = await import('vue')
  return { default: { name: 'HITLModal', props: { requests: Array, inline: Boolean, showStop: Boolean }, render() { return h('div', { 'data-test': 'shared-hitl', 'data-inline': String(this.inline) }) } } }
})

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(async () => ({ data: { first_name: 'Ada' } })),
  getConversationToolResults: vi.fn(async () => ({ data: { results: [] } })),
}))
vi.mock('@/services/api', () => ({ default: apiMock }))

const { default: WfAgentBar } = await import('./WfAgentBar.vue')

function fakeProposal() {
  return {
    hunks: ref([]), issues: ref([]), proposalId: ref(null),
    receive: vi.fn(async () => true),
    accept: vi.fn(() => true), reject: vi.fn(() => true), acceptAll: vi.fn(() => 0), rejectAll: vi.fn(() => 0), clear: vi.fn(),
  }
}
function mountBar(props = {}) {
  const proposal = props.proposal || fakeProposal()
  const wrapper = mount(WfAgentBar, {
    props: { open: true, doc: { refreshSettings: vi.fn() }, history: {}, proposal, graphId: 42, ...props },
    attachTo: document.body,
    global: { stubs: { 'router-link': RouterLinkStub, RouterLink: RouterLinkStub } },
  })
  return { wrapper, proposal }
}

beforeEach(() => {
  store.current = makeStore()
  localStorage.clear()
  restoreDraft.mockClear()
})

describe('WfAgentBar is the main chat', () => {
  it('takes the shared store for this workflow: the agent socket, the Super Agent, workflow_context and its frame hook', async () => {
    mountBar()
    await flushPromises()
    const chat = store.current
    expect(chat.reset).toHaveBeenCalled()
    expect(chat.repoId).toBe(0)
    expect(chat.workflowContext).toEqual({ graph_id: 42 })
    expect(typeof chat.workflowContext.graph_id).toBe('number')
    expect(typeof chat.surfaceHandler).toBe('function')
    expect(chat.setAgent).toHaveBeenCalledWith('7')
  })

  it('draws the main chat\'s list, inline questions and approvals, task list and composer', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    Object.assign(store.current, { messages: [{ id: 1, role: 'user' }], hitlRequests: [{ id: 'q' }], todos: [{ id: 't' }] })
    await nextTick()
    expect(wrapper.find('[data-test="shared-list"]').exists()).toBe(true)
    expect(wrapper.get('[data-test="shared-hitl"]').attributes('data-inline')).toBe('true')
    expect(wrapper.find('[data-test="shared-tasks"]').exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'ChatComposer' }).props('placeholder')).toBe('Describe what to build or change…')
    expect(wrapper.find('[data-test="wfab-input"]').exists()).toBe(false)          // no chat of its own
  })

  it('a Work turn\'s questions go on its rail, as in Chat', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    Object.assign(store.current, { messages: [{ id: 1, role: 'assistant' }], hitlRequests: [{ id: 'q' }], latestTurnIsWork: true })
    await nextTick()
    expect(wrapper.findAll('[data-test="shared-hitl"]')).toHaveLength(1)
    expect(wrapper.find('[data-test="shared-list"] [data-test="shared-hitl"]').exists()).toBe(true)
  })

  it('sends with the main chat\'s send, and puts an unsent message back in the box', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    const composer = wrapper.findComponent({ name: 'ChatComposer' })
    composer.vm.$emit('send', 'Add a Slack step')
    await flushPromises()
    expect(store.current.sendMessage).toHaveBeenCalledWith('Add a Slack step')
    store.current.sendMessage.mockResolvedValueOnce(false)
    composer.vm.$emit('send', 'Try again')
    await flushPromises()
    expect(restoreDraft).toHaveBeenCalledWith('Try again')
  })

  it('takes the workflow_proposal of this workflow through the surface hook; refreshes the settings after the agent changed them', async () => {
    const { wrapper, proposal } = mountBar({ open: false })
    await flushPromises()
    const handle = store.current.surfaceHandler
    expect(handle({ type: 'workflow_proposal', graph_id: 41, operations: [] })).toBe(true)
    expect(proposal.receive).not.toHaveBeenCalled()
    expect(handle({ type: 'workflow_proposal', graph_id: '42', operations: [{ op: 'add_node' }] })).toBe(true)
    await flushPromises()
    expect(proposal.receive).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('update:open')[0]).toEqual([true])
    expect(handle({ type: 'tool_result', tool_name: 'WORKFLOW_SETTINGS', success: true })).toBe(false)
    expect(wrapper.props('doc').refreshSettings).toHaveBeenCalledTimes(1)
    expect(handle({ type: 'tool_result', tool_name: 'WORKFLOW_GET', success: true })).toBe(false)
    expect(handle({ type: 'assistant_message_chunk', content: 'x' })).toBe(false)      // the chat draws every other frame
    expect(wrapper.props('doc').refreshSettings).toHaveBeenCalledTimes(1)
  })

  it('gives the store back when the builder closes', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    const chat = store.current
    wrapper.unmount()
    expect(chat.surfaceHandler).toBeNull()
    expect(chat.workflowContext).toBeNull()
    expect(chat.repoId).toBe(5)
    expect(chat.selectedAgentId).toBe('main-agent')
  })

  it('says why nothing can be sent when the Super Agent cannot be loaded', async () => {
    store.current = makeStore({ ensureSuperAgent: vi.fn(async () => null) })
    const { wrapper } = mountBar()
    await flushPromises()
    expect(wrapper.get('[data-test="ec-agent-error"]').text()).toContain('Your Super Agent could not be loaded, so this chat cannot send')
  })
})

describe('WfAgentBar, the builder\'s own parts', () => {
  it('greets the person by first name, and offers Get ideas and Ask how something works', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    expect(wrapper.get('[data-test="wfab-hello"]').text()).toContain('Hi Ada, what should this workflow do?')
    await wrapper.get('[data-test="wfab-ideas"]').trigger('click')
    expect(wrapper.emitted('ideas')).toHaveLength(1)
    await wrapper.get('[data-test="wfab-ask"]').trigger('click')
    expect(restoreDraft).toHaveBeenCalledWith('How does ')
  })

  it('keeps this workflow\'s conversation: its id is remembered, opened again, and New conversation forgets it', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    store.current.conversationId = '99'
    await nextTick()
    expect(localStorage.getItem('aadml.workflow.builderChat.42')).toBe('99')
    wrapper.unmount()
    store.current = makeStore()
    const again = mountBar().wrapper
    await flushPromises()
    expect(store.current.openConversation).toHaveBeenCalledWith('99')
    await again.get('[data-test="wfab-new"]').trigger('click')
    expect(localStorage.getItem('aadml.workflow.builderChat.42')).toBeNull()
  })

  it('a remembered conversation that cannot be opened starts fresh and says so', async () => {
    localStorage.setItem('aadml.workflow.builderChat.42', '77')
    store.current = makeStore({ openConversation: vi.fn(async function () { this.error = 'gone' }) })
    const { wrapper } = mountBar()
    await flushPromises()
    expect(localStorage.getItem('aadml.workflow.builderChat.42')).toBeNull()
    expect(wrapper.get('[data-test="wfab-history-error"]').text()).toContain('could not be read')
  })

  it('lists hunks with per-hunk accept/reject, refused items with their message, and accept/reject all', async () => {
    const proposal = fakeProposal()
    proposal.hunks.value = [
      { index: 0, op: { op: 'update_node' }, target: { kind: 'node', id: 'a' }, mark: 'change', error: null, state: 'pending', summary: 'Change step “a”: label' },
      { index: 1, op: { op: 'update_node' }, target: { kind: 'node', id: 'b' }, mark: 'change', error: { message: 'contains a redaction marker' }, state: 'refused', summary: 'Change step “b”' },
    ]
    const { wrapper } = mountBar({ proposal })
    expect(wrapper.get('[data-test="wfab-refused"]').text()).toContain('contains a redaction marker')
    expect(wrapper.find('[data-test="wfab-accept-1"]').exists()).toBe(false)
    await wrapper.get('[data-test="wfab-accept-0"]').trigger('click')
    expect(proposal.accept).toHaveBeenCalledWith(0)
    await wrapper.get('[data-test="wfab-reject-0"]').trigger('click')
    expect(proposal.reject).toHaveBeenCalledWith(0)
    await wrapper.get('[data-test="wfab-accept-all"]').trigger('click')
    await wrapper.get('[data-test="wfab-reject-all"]').trigger('click')
    expect(proposal.acceptAll).toHaveBeenCalled()
    expect(proposal.rejectAll).toHaveBeenCalled()
  })

  it('after an accept, says the draft is unsaved and offers to undo the agent change', async () => {
    const proposal = fakeProposal()
    proposal.hunks.value = [{ index: 0, op: { op: 'remove_node' }, target: { kind: 'node', id: 'a' }, mark: 'remove', error: null, state: 'accepted', summary: 'Remove step “a”' }]
    const history = { canUndo: ref(true), undoLabel: ref('Agent change'), undo: vi.fn(() => true) }
    const { wrapper } = mountBar({ proposal, history, doc: { dirty: ref(true) } })
    expect(wrapper.get('[data-test="wfab-unsaved"]').text()).toContain('Save the workflow to keep them')
    await wrapper.get('[data-test="wfab-undo"]').trigger('click')
    expect(history.undo).toHaveBeenCalled()
  })

  it('shows the answer of Explain, its progress and its failure with Try again', async () => {
    const { wrapper } = mountBar({ explain: { status: 'loading', text: '', error: '' } })
    expect(wrapper.get('[data-test="wfab-explain"]').text()).toContain('Explaining the workflow')
    await wrapper.setProps({ explain: { status: 'done', text: 'It **sends** a Slack message every morning.', error: '' } })
    expect(wrapper.get('[data-test="wfab-explain"] strong').text()).toBe('sends')
    await wrapper.setProps({ explain: { status: 'error', text: '', error: 'Your balance is $0.00.' } })
    expect(wrapper.get('[data-test="wfab-explain"] [role="alert"]').text()).toContain('Your balance is $0.00.')
    await wrapper.get('[data-test="wfab-explain"] button').trigger('click')
    expect(wrapper.emitted('explain-retry')).toHaveLength(1)
  })

  it('shows a test run the agent started as a card that opens the run in the console (ADM-1467)', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    const handle = store.current.surfaceHandler
    const result = (tool, out) => ({ type: 'tool_result', tool, success: true, output: JSON.stringify(out) })
    const failed = {
      graph_id: 42, run: { id: 901, status: 'failed', test: true, until_node: 'think', unsaved_draft: true },
      summary: { steps_passed: 2, steps_failed: 1, steps_skipped: 0, cost_usd: 0.0123 },
    }
    // Another workflow's test, a read of a run that is not on a card, and a failed call draw nothing.
    expect(handle(result('WORKFLOW_TEST_RUN', { ...failed, graph_id: 41 }))).toBe(false)
    expect(handle(result('WORKFLOW_RUN_LOG', failed))).toBe(false)
    handle({ type: 'tool_result', tool: 'WORKFLOW_TEST_RUN', success: false, output: '' })
    await nextTick()
    expect(wrapper.find('[data-test="wfab-tests"]').exists()).toBe(false)

    expect(handle(result('WORKFLOW_TEST_RUN', failed))).toBe(false)          // the chat still draws the tool row
    await nextTick()
    const card = wrapper.get('[data-test="wfab-test-901"]')
    expect(card.text()).toContain('Test run #901: failed')
    expect(card.get('[data-test="wfab-test-meta"]').text()).toBe('2 passed · 1 failed · cost $0.0123 · up to think · with proposed changes')
    expect(card.classes()).toContain('is-no')
    await wrapper.get('[data-test="wfab-test-open-901"]').trigger('click')
    expect(wrapper.emitted('open-run')).toEqual([[901]])

    // A later read of the same run updates its card instead of adding one.
    handle(result('WORKFLOW_RUN_LOG', { ...failed, run: { ...failed.run, status: 'success' }, summary: { steps_passed: 3, steps_failed: 0, cost_usd: 0.5 } }))
    await nextTick()
    expect(wrapper.findAll('[data-test^="wfab-test-open-"]')).toHaveLength(1)
    expect(wrapper.get('[data-test="wfab-test-901"]').text()).toContain('Test run #901: passed')
    expect(wrapper.get('[data-test="wfab-test-901"] [data-test="wfab-test-meta"]').text()).toContain('cost $0.50')

    // A run still going shows as running; New conversation clears the cards.
    handle(result('WORKFLOW_TEST_RUN', { graph_id: 42, run: { id: 902, status: 'queued', test: true }, summary: {} }))
    await nextTick()
    expect(wrapper.get('[data-test="wfab-test-902"]').text()).toContain('Test run #902: running')
    store.current.messages = [{ id: 1, role: 'user' }]
    await nextTick()
    await wrapper.get('[data-test="wfab-new"]').trigger('click')
    expect(wrapper.find('[data-test="wfab-tests"]').exists()).toBe(false)
  })

  it('draws the cards again from the results recorded in a conversation opened again (ADM-1467)', async () => {
    const out = (status, extra = {}) => JSON.stringify({
      graph_id: 42, run: { id: 905, status, test: true, ...extra }, summary: { steps_passed: 1, steps_failed: status === 'failed' ? 1 : 0, cost_usd: 0.002 } })
    apiMock.getConversationToolResults.mockResolvedValueOnce({ data: { results: [
      { tool: 'WORKFLOW_TEST_RUN', output: out('running') },
      { tool: 'WORKFLOW_TEST_RUN', output: JSON.stringify({ graph_id: 41, run: { id: 906, status: 'success', test: true }, summary: {} }) },
      { tool: 'WORKFLOW_RUN_LOG', output: out('failed') },          // a later read of the same run: its card updates
      { tool: 'WORKFLOW_TEST_RUN', error: 'not found' },            // a result that could not be read: no card
    ] } })
    const { wrapper } = mountBar()
    await flushPromises()
    store.current.conversationId = '99'
    await flushPromises()
    expect(apiMock.getConversationToolResults).toHaveBeenCalledWith('99', ['WORKFLOW_TEST_RUN', 'WORKFLOW_RUN_LOG'])
    expect(wrapper.findAll('[data-test^="wfab-test-open-"]')).toHaveLength(1)     // the other workflow's is not drawn
    expect(wrapper.get('[data-test="wfab-test-905"]').text()).toContain('Test run #905: failed')
    expect(wrapper.get('[data-test="wfab-test-905"] [data-test="wfab-test-meta"]').text()).toBe('1 passed · 1 failed · cost $0.002')

    // Another conversation: its own results only; one that cannot be read shows none.
    apiMock.getConversationToolResults.mockRejectedValueOnce(new Error('offline'))
    store.current.conversationId = '100'
    await flushPromises()
    expect(wrapper.find('[data-test="wfab-tests"]').exists()).toBe(false)
  })

  it('Esc asks the page to close the panel', async () => {
    const { wrapper } = mountBar()
    await wrapper.get('[data-test="wf-agent-bar"]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('update:open')[0]).toEqual([false])
  })
})
