// @vitest-environment jsdom
// WfAgentBar (ADM-1333, plan §3.4; the AI side panel, ADM-1413 plan §10.1): THE ONE CHAT (owner, 2026-12-02). The panel
// builds no chat of its own: it draws the shared chat store with the main chat's ChatMessageList, HITLModal (inline),
// ChatTaskList and ChatComposer, puts this workflow's context on the store while the builder is open, takes the
// `workflow_proposal` frames through the store's surface hook, and gives the store back when the builder closes.
// Conversation first (ADM-1471, 2026-12-07): the proposed changes are ONE card under the reply that proposed them, a test
// run's card sits under the reply that ran it, the composer has no Chat/Work switch and no agent picker (the model is in
// the header's settings button), and the panel is resized from its right edge, its width kept in this browser.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises, RouterLinkStub } from '@vue/test-utils'
import { reactive, ref, nextTick } from 'vue'

// Every object is named by its UUID, as the API names it (ADM-1452); the old number is the last digits. Hoisted: the
// store's stand-in below reads them.
const ids = vi.hoisted(() => {
  const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  return { uuid, REPO: uuid(5), SUPER_AGENT: uuid(7), WORKFLOW_AGENT: uuid(8), GRAPH: uuid(42), OTHER_GRAPH: uuid(41) }
})
const { uuid, REPO, WORKFLOW_AGENT, GRAPH, OTHER_GRAPH } = ids
const CHAT = uuid(99)
const OTHER_CHAT = uuid(100)
const RUN = uuid(901)
const QUEUED_RUN = uuid(902)
const KEPT_RUN = uuid(905)
const HISTORY_KEY = `aadml.workflow.builderChat.${GRAPH}`

const store = vi.hoisted(() => ({ current: null }))
function makeStore(over = {}) {
  return reactive({
    messages: [], hitlRequests: [], todos: [], pendingAttachments: [], error: '', isBusy: false, isStreaming: false,
    latestTurnIsWork: false, connectionLost: false, conversationId: null, selectedAgentId: 'main-agent', repoId: ids.REPO,
    currentAgent: { agent_run_mode: 'manual' }, isSharedAgent: true, workflowContext: null, surfaceHandler: null,
    reset: vi.fn(function () { this.messages = []; this.conversationId = null }),
    setAgent: vi.fn(function (id) { this.selectedAgentId = String(id) }),
    ensureSuperAgent: vi.fn(async () => ({ id: ids.SUPER_AGENT, is_platform_super_agent: true })),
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
// The list stand-in draws the store's messages in order, each followed by the page's after-message slot, as the real one does.
vi.mock('@/components/chat/ChatMessageList.vue', async () => {
  const { h, defineComponent } = await import('vue')
  return {
    default: defineComponent({
      name: 'ChatMessageList', props: ['foldDetails'],
      setup(_p, { expose }) { expose({ scrollToBottom: () => {} }) },
      render() {
        const msgs = store.current.messages || []
        const latest = [...msgs].reverse().find((m) => m.role === 'assistant')?.id
        return h('div', { 'data-test': 'shared-list' }, [
          this.$slots.before?.(),
          ...msgs.map((m) => h('div', { key: m.id, 'data-test': `msg-${m.id}`, class: 'stub-msg' }, [
            h('span', { class: 'stub-text' }, m.content || ''),
            this.$slots['after-message']?.({ message: m, latest: m.id === latest }),
          ])),
          this.$slots.after?.(),
          this.$slots['rail-pending']?.(),
        ])
      },
    }),
  }
})
vi.mock('@/components/chat/ChatComposer.vue', async () => {
  const { h, defineComponent } = await import('vue')
  return {
    default: defineComponent({
      name: 'ChatComposer', props: ['placeholder', 'streaming', 'agentId', 'isSharedAgent', 'minimal', 'allowAttachments'], emits: ['send', 'stop'],
      setup(_p, { expose }) { expose({ restoreDraft }) },
      render() { return h('div', { 'data-test': 'shared-composer', 'data-placeholder': this.placeholder }) },
    }),
  }
})
vi.mock('@/components/chat/ChatTaskList.vue', async () => {
  const { h } = await import('vue')
  return { default: { name: 'ChatTaskList', props: { todos: Array, running: Boolean, compact: Boolean, line: Boolean }, render() { return h('div', { 'data-test': 'shared-tasks', 'data-line': String(!!this.line) }) } } }
})
vi.mock('@/components/agent/AgentModelPicker.vue', async () => {
  const { h } = await import('vue')
  return { default: { name: 'AgentModelPicker', props: { agentId: [String, Number], icon: Boolean, placement: String }, render() { return h('div', { class: 'amp' }, [h('button', { 'data-test': 'model-settings' })]) } } }
})
vi.mock('@/components/HITLModal.vue', async () => {
  const { h } = await import('vue')
  return { default: { name: 'HITLModal', props: { requests: Array, inline: Boolean, showStop: Boolean }, render() { return h('div', { 'data-test': 'shared-hitl', 'data-inline': String(this.inline) }) } } }
})

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(async () => ({ data: { first_name: 'Ada' } })),
  getConversationToolResults: vi.fn(async () => ({ data: { results: [] } })),
  // ADM-1582: the waiting proposal and the person's answer to it, kept on the server.
  getWaitingWorkflowProposal: vi.fn(async () => ({ data: { proposal: null } })),
  saveWorkflowProposalDecisions: vi.fn(async () => ({ data: {} })),
  // ADM-1523: the built-in Workflow Agent the panel chats with.
  getWorkflowBuilderAgent: vi.fn(async () => ({ data: { agent_id: ids.WORKFLOW_AGENT } })),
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
    props: { open: true, doc: { refreshSettings: vi.fn() }, history: {}, proposal, graphId: GRAPH, ...props },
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
  it('takes the shared store for this workflow: the agent socket, the Workflow Agent, workflow_context and its frame hook', async () => {
    mountBar()
    await flushPromises()
    const chat = store.current
    expect(chat.reset).toHaveBeenCalled()
    expect(chat.repoId).toBe(0)
    // ADM-1522: a function read at send time; with no unsaved changes, no selection and no run it is the workflow alone.
    expect(typeof chat.workflowContext).toBe('function')
    expect(chat.workflowContext()).toEqual({ graph_id: GRAPH })
    expect(typeof chat.workflowContext().graph_id).toBe('string')
    expect(typeof chat.surfaceHandler).toBe('function')
    expect(chat.setAgent).toHaveBeenCalledWith(WORKFLOW_AGENT)
    expect(chat.ensureSuperAgent).not.toHaveBeenCalled()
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
    expect(handle({ type: 'workflow_proposal', graph_id: OTHER_GRAPH, operations: [] })).toBe(true)
    expect(proposal.receive).not.toHaveBeenCalled()
    expect(handle({ type: 'workflow_proposal', graph_id: GRAPH, operations: [{ op: 'add_node' }] })).toBe(true)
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
    expect(chat.repoId).toBe(REPO)
    expect(chat.selectedAgentId).toBe('main-agent')
  })

  it('says why nothing can be sent when the Workflow Agent cannot be loaded, and tries again', async () => {
    apiMock.getWorkflowBuilderAgent.mockRejectedValueOnce(new Error('offline'))
    const { wrapper } = mountBar()
    await flushPromises()
    expect(wrapper.get('[data-test="wfab-agent-state"]').text()).toContain('The Workflow Agent could not be loaded, so this chat cannot send')
    expect(wrapper.findComponent({ name: 'EmbeddedChat' }).exists()).toBe(false)
    await wrapper.get('[data-test="wfab-agent-state"] button').trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'EmbeddedChat' }).exists()).toBe(true)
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
    store.current.conversationId = CHAT
    await nextTick()
    expect(localStorage.getItem(HISTORY_KEY)).toBe(CHAT)
    wrapper.unmount()
    store.current = makeStore()
    const again = mountBar().wrapper
    await flushPromises()
    expect(store.current.openConversation).toHaveBeenCalledWith(CHAT)
    await again.get('[data-test="wfab-new"]').trigger('click')
    expect(localStorage.getItem(HISTORY_KEY)).toBeNull()
  })

  it('a conversation kept by a number (from before ADM-1452) names nothing: it is not opened, and a new one starts', async () => {
    localStorage.setItem(HISTORY_KEY, '77')
    const { wrapper } = mountBar()
    await flushPromises()
    expect(store.current.openConversation).not.toHaveBeenCalled()
    expect(apiMock.getConversationToolResults).not.toHaveBeenCalledWith('77', expect.anything())
    expect(wrapper.find('[data-test="wfab-history-error"]').exists()).toBe(false)
    // The first conversation of this visit is the one kept from now on.
    store.current.conversationId = CHAT
    await nextTick()
    expect(localStorage.getItem(HISTORY_KEY)).toBe(CHAT)
  })

  it('a remembered conversation that cannot be opened starts fresh and says so', async () => {
    localStorage.setItem(HISTORY_KEY, uuid(77))
    store.current = makeStore({ openConversation: vi.fn(async function () { this.error = 'gone' }) })
    const { wrapper } = mountBar()
    await flushPromises()
    expect(store.current.openConversation).toHaveBeenCalledWith(uuid(77))
    expect(localStorage.getItem(HISTORY_KEY)).toBeNull()
    expect(wrapper.get('[data-test="wfab-history-error"]').text()).toContain('could not be read')
  })

  it('the proposed changes are ONE card under the reply that proposed them, with Review, Reject all and Accept all', async () => {
    const proposal = fakeProposal()
    const hunks = [
      { index: 0, op: { op: 'update_node' }, target: { kind: 'node', id: 'a' }, mark: 'change', error: null, state: 'pending', summary: 'Change step “a”: label' },
      { index: 1, op: { op: 'update_node' }, target: { kind: 'node', id: 'b' }, mark: 'change', error: { message: 'contains a redaction marker' }, state: 'refused', summary: 'Change step “b”' },
      { index: 2, op: { op: 'add_edge' }, target: { kind: 'edge', id: 'e' }, mark: 'add', error: null, state: 'pending', summary: 'Connect “a” to “c”' },
    ]
    proposal.receive = vi.fn(async () => { proposal.hunks.value = hunks; return true })
    const { wrapper } = mountBar({ proposal })
    await flushPromises()
    store.current.messages = [
      { id: 1, role: 'user', content: 'Add a step' },
      { id: 2, role: 'assistant', content: 'Here are the changes.' },
    ]
    store.current.surfaceHandler({ type: 'workflow_proposal', graph_id: GRAPH, operations: [] })
    await flushPromises()
    // The agent goes on with a later reply: the card stays under the one that proposed it.
    store.current.messages = [...store.current.messages, { id: 3, role: 'user', content: 'Thanks' }, { id: 4, role: 'assistant', content: 'Done.' }]
    await nextTick()

    const cards = wrapper.findAll('[data-test="wfab-proposal"]')
    expect(cards).toHaveLength(1)
    expect(wrapper.find('[data-test="msg-2"] [data-test="wfab-proposal"]').exists()).toBe(true)
    expect(wrapper.get('[data-test="wfac-summary"]').text()).toBe('3 changes: 2 steps, 1 connection')
    expect(wrapper.get('[data-test="wfab-pending-count"]').text()).toBe('2 waiting')
    expect(wrapper.get('[data-test="wfab-announce"]').text()).toContain("The agent proposed 3 changes, 1 can’t be applied")

    // Review opens the list: each change with its own accept and reject; a refused one says why.
    expect(wrapper.get('[data-test="wfac-list"]').isVisible()).toBe(false)
    await wrapper.get('[data-test="wfac-review"]').trigger('click')
    expect(wrapper.get('[data-test="wfac-list"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-test="wfab-refused"]').text()).toContain('contains a redaction marker')
    expect(wrapper.find('[data-test="wfab-accept-1"]').exists()).toBe(false)
    await wrapper.get('[data-test="wfab-accept-0"]').trigger('click')
    expect(proposal.accept).toHaveBeenCalledWith(0)
    await wrapper.get('[data-test="wfab-reject-2"]').trigger('click')
    expect(proposal.reject).toHaveBeenCalledWith(2)
    await wrapper.get('[data-test="wfab-accept-all"]').trigger('click')
    await wrapper.get('[data-test="wfab-reject-all"]').trigger('click')
    expect(proposal.acceptAll).toHaveBeenCalled()
    expect(proposal.rejectAll).toHaveBeenCalled()
  })

  it('a proposal with no reply of this conversation to sit under closes the conversation', async () => {
    const proposal = fakeProposal()
    proposal.hunks.value = [{ index: 0, op: { op: 'add_node' }, target: { kind: 'node', id: 'a' }, mark: 'add', error: null, state: 'pending', summary: 'Add step “a”' }]
    const { wrapper } = mountBar({ proposal })
    await flushPromises()
    store.current.messages = [{ id: 1, role: 'user' }, { id: 2, role: 'assistant' }]
    await nextTick()
    expect(wrapper.findAll('[data-test="wfab-proposal"]')).toHaveLength(1)
    expect(wrapper.find('[data-test="msg-2"] [data-test="wfab-proposal"]').exists()).toBe(false)
  })

  it('once decided, the card is one line: what was accepted, that the draft needs saving, and Undo', async () => {
    const proposal = fakeProposal()
    proposal.hunks.value = [
      { index: 0, op: { op: 'remove_node' }, target: { kind: 'node', id: 'a' }, mark: 'remove', error: null, state: 'accepted', summary: 'Remove step “a”' },
      { index: 1, op: { op: 'add_edge' }, target: { kind: 'edge', id: 'e' }, mark: 'add', error: null, state: 'accepted', summary: 'Connect “b” to “c”' },
    ]
    const history = { canUndo: ref(true), undoLabel: ref('Agent change'), undo: vi.fn(() => true) }
    const { wrapper } = mountBar({ proposal, history, doc: { dirty: ref(true) } })
    await flushPromises()                                    // the Workflow Agent's id is loaded first (ADM-1523)
    expect(wrapper.get('[data-test="wfac-result"]').text()).toBe('Accepted 2 changes. Save to keep them.')
    expect(wrapper.find('[data-test="wfab-accept-all"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="wfab-pending-count"]').exists()).toBe(false)
    await wrapper.get('[data-test="wfab-undo"]').trigger('click')
    expect(history.undo).toHaveBeenCalled()
  })

  it('shows the answer of Explain, its progress and its failure with Try again', async () => {
    const { wrapper } = mountBar({ explain: { status: 'loading', text: '', error: '' } })
    await flushPromises()                                    // the Workflow Agent's id is loaded first (ADM-1523)
    expect(wrapper.get('[data-test="wfab-explain"]').text()).toContain('Explaining the workflow')
    await wrapper.setProps({ explain: { status: 'done', text: 'It **sends** a Slack message every morning.', error: '' } })
    expect(wrapper.get('[data-test="wfab-explain"] strong').text()).toBe('sends')
    await wrapper.setProps({ explain: { status: 'error', text: '', error: 'Your balance is $0.00.' } })
    expect(wrapper.get('[data-test="wfab-explain"] [role="alert"]').text()).toContain('Your balance is $0.00.')
    await wrapper.get('[data-test="wfab-explain"] button').trigger('click')
    expect(wrapper.emitted('explain-retry')).toHaveLength(1)
  })

  it('shows a test run the agent started as a card under the reply that ran it, opening the run in the console (ADM-1467)', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    store.current.messages = [{ id: 1, role: 'user', content: 'Test it' }, { id: 2, role: 'assistant', content: 'Testing.' }]
    await nextTick()
    const handle = store.current.surfaceHandler
    const result = (tool, out) => ({ type: 'tool_result', tool, success: true, output: JSON.stringify(out) })
    const failed = {
      graph_id: GRAPH, run: { id: RUN, status: 'failed', test: true, until_node: 'think', unsaved_draft: true },
      summary: { steps_passed: 2, steps_failed: 1, steps_skipped: 0, cost_usd: 0.0123 },
    }
    // Another workflow's test, a read of a run that is not on a card, and a failed call draw nothing.
    expect(handle(result('WORKFLOW_TEST_RUN', { ...failed, graph_id: OTHER_GRAPH }))).toBe(false)
    expect(handle(result('WORKFLOW_RUN_LOG', failed))).toBe(false)
    handle({ type: 'tool_result', tool: 'WORKFLOW_TEST_RUN', success: false, output: '' })
    await nextTick()
    expect(wrapper.findAll('[data-test^="wfab-test-open-"]')).toHaveLength(0)

    expect(handle(result('WORKFLOW_TEST_RUN', failed))).toBe(false)          // the chat still draws the tool row
    // The agent writes on in a later reply: the card stays where the run happened.
    store.current.messages = [...store.current.messages, { id: 3, role: 'user', content: 'And?' }, { id: 4, role: 'assistant', content: 'It failed.' }]
    await nextTick()
    expect(wrapper.find(`[data-test="msg-2"] [data-test="wfab-test-${RUN}"]`).exists()).toBe(true)
    expect(wrapper.find(`[data-test="msg-4"] [data-test="wfab-test-${RUN}"]`).exists()).toBe(false)
    const card = wrapper.get(`[data-test="wfab-test-${RUN}"]`)
    expect(card.text()).toContain(`Test run #${RUN} failed`)
    expect(card.get('[data-test="wfab-test-meta"]').text()).toBe('2 passed · 1 failed · cost $0.0123 · up to think · with proposed changes')
    expect(card.classes()).toContain('is-no')
    await wrapper.get(`[data-test="wfab-test-open-${RUN}"]`).trigger('click')
    expect(wrapper.emitted('open-run')).toEqual([[RUN]])

    // A later read of the same run updates its card instead of adding one.
    handle(result('WORKFLOW_RUN_LOG', { ...failed, run: { ...failed.run, status: 'success' }, summary: { steps_passed: 3, steps_failed: 0, cost_usd: 0.5 } }))
    await nextTick()
    expect(wrapper.findAll('[data-test^="wfab-test-open-"]')).toHaveLength(1)
    expect(wrapper.get(`[data-test="msg-2"] [data-test="wfab-test-${RUN}"]`).text()).toContain(`Test run #${RUN} passed`)
    expect(wrapper.get(`[data-test="wfab-test-${RUN}"] [data-test="wfab-test-meta"]`).text()).toContain('cost $0.50')

    // A run still going shows as running; New conversation clears the cards.
    handle(result('WORKFLOW_TEST_RUN', { graph_id: GRAPH, run: { id: QUEUED_RUN, status: 'queued', test: true }, summary: {} }))
    await nextTick()
    expect(wrapper.get(`[data-test="msg-4"] [data-test="wfab-test-${QUEUED_RUN}"]`).text()).toContain(`Test run #${QUEUED_RUN} running`)
    await wrapper.get('[data-test="wfab-new"]').trigger('click')
    expect(wrapper.findAll('[data-test^="wfab-test-open-"]')).toHaveLength(0)
  })

  it('draws the cards again from the results recorded in a conversation opened again (ADM-1467)', async () => {
    const out = (status, extra = {}) => JSON.stringify({
      graph_id: GRAPH, run: { id: KEPT_RUN, status, test: true, ...extra }, summary: { steps_passed: 1, steps_failed: status === 'failed' ? 1 : 0, cost_usd: 0.002 } })
    apiMock.getConversationToolResults.mockResolvedValueOnce({ data: { results: [
      { tool: 'WORKFLOW_TEST_RUN', output: out('running') },
      { tool: 'WORKFLOW_TEST_RUN', output: JSON.stringify({ graph_id: OTHER_GRAPH, run: { id: uuid(906), status: 'success', test: true }, summary: {} }) },
      { tool: 'WORKFLOW_RUN_LOG', output: out('failed') },          // a later read of the same run: its card updates
      { tool: 'WORKFLOW_TEST_RUN', error: 'not found' },            // a result that could not be read: no card
    ] } })
    const { wrapper } = mountBar()
    await flushPromises()
    store.current.conversationId = CHAT
    await flushPromises()
    expect(apiMock.getConversationToolResults).toHaveBeenCalledWith(CHAT, ['WORKFLOW_TEST_RUN', 'WORKFLOW_RUN_LOG'])
    expect(wrapper.findAll('[data-test^="wfab-test-open-"]')).toHaveLength(1)     // the other workflow's is not drawn
    expect(wrapper.get(`[data-test="wfab-test-${KEPT_RUN}"]`).text()).toContain(`Test run #${KEPT_RUN} failed`)
    expect(wrapper.get(`[data-test="wfab-test-${KEPT_RUN}"] [data-test="wfab-test-meta"]`).text()).toBe('1 passed · 1 failed · cost $0.002')

    // Another conversation: its own results only; one that cannot be read shows none.
    apiMock.getConversationToolResults.mockRejectedValueOnce(new Error('offline'))
    store.current.conversationId = OTHER_CHAT
    await flushPromises()
    expect(wrapper.findAll('[data-test^="wfab-test-open-"]')).toHaveLength(0)
  })

  describe('a proposal read again after a reload, its answer kept on the server (ADM-1582)', () => {
    // The real proposal on a small workflow: one trigger. The agent proposed a step and its connection.
    const OPS = [
      { op: 'add_node', node: { id: 'n1', type: 'logic.delay', position: { x: 300, y: 0 }, data: { label: 'Wait' } } },
      { op: 'add_edge', edge: { id: 'e1', source: 't', target: 'n1' } },
    ]
    const waiting = (id, extra = {}) => ({ proposal_id: id, graph_id: GRAPH, operations: OPS, errors: [],
      decisions: ['pending', 'pending'], created_at: '2026-12-17T00:00:00Z', ...extra })
    function realDoc(nodes = [{ id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, data: {} }], edges = []) {
      const clone = (v) => JSON.parse(JSON.stringify(v))
      return {
        name: ref('W'), nodes: ref(clone(nodes)), edges: ref(clone(edges)), vars: ref({}), notes: ref([]),
        loading: ref(false), dirty: ref(false), refreshSettings: vi.fn(),
        toEditableNode: (n) => ({ id: n.id, type: n.type, position: { ...(n.position || { x: 0, y: 0 }) }, data: clone(n.data || {}) }),
      }
    }
    async function openWith(proposalOnServer, doc = realDoc()) {
      const { useWorkflowProposal } = await import('@/composables/useWorkflowProposal')
      const history = { run: vi.fn(), undo: vi.fn(), canUndo: ref(false), undoLabel: ref('') }
      const proposal = useWorkflowProposal(doc, history, { confirm: vi.fn(async () => true), notify: { error: vi.fn(), warning: vi.fn() } })
      apiMock.getWaitingWorkflowProposal.mockResolvedValueOnce({ data: { proposal: proposalOnServer } })
      const { wrapper } = mountBar({ proposal, doc, history })
      await flushPromises()
      store.current.conversationId = CHAT
      await flushPromises()
      return { wrapper, proposal }
    }
    // The answer is the server's: no key of this browser holds it (it once did: aadml.workflow.proposalDecided.<id>).
    const proposalKeys = () => Object.keys(localStorage).filter((k) => k.toLowerCase().includes('proposal'))
    beforeEach(() => {
      apiMock.getWaitingWorkflowProposal.mockClear()
      apiMock.saveWorkflowProposalDecisions.mockReset()
      apiMock.saveWorkflowProposalDecisions.mockImplementation(async () => ({ data: {} }))
    })

    it('asks the server for this workflow and chat, and shows the waiting proposal: the card, its changes and the ghost steps', async () => {
      const { wrapper, proposal } = await openWith(waiting('wfp_new'))
      expect(apiMock.getWaitingWorkflowProposal).toHaveBeenCalledWith(GRAPH, CHAT)
      expect(proposal.proposalId.value).toBe('wfp_new')
      expect(wrapper.findAll('[data-test="wfab-proposal"]')).toHaveLength(1)
      expect(wrapper.find('[data-test="wfab-accept-all"]').exists()).toBe(true)
      expect(wrapper.find('[data-test="wfab-reject-all"]').exists()).toBe(true)
      expect(wrapper.findAll('[data-test^="wfab-hunk-"]')).toHaveLength(2)
      expect(proposal.ghostNodes.value.map((n) => n.id)).toEqual(['n1'])
      expect(wrapper.get('[data-test="wfab-pending-count"]').text()).toBe('2 waiting')
      expect(apiMock.saveWorkflowProposalDecisions).not.toHaveBeenCalled()     // nothing changed: nothing sent
    })

    it('brings each change back as it was answered on another browser', async () => {
      const { wrapper, proposal } = await openWith(waiting('wfp_new', { decisions: ['rejected', 'pending'] }))
      expect(proposal.hunks.value.map((h) => h.state)).toEqual(['rejected', 'pending'])
      expect(proposal.ghostNodes.value).toEqual([])                            // the rejected step is not drawn
      expect(wrapper.get('[data-test="wfab-pending-count"]').text()).toBe('1 waiting')
      expect(proposalKeys()).toEqual([])                                       // nothing kept in this browser
    })

    it('a change the server saved as refused comes back refused, with a reason', async () => {
      const { proposal } = await openWith(waiting('wfp_new', { decisions: ['pending', 'refused'] }))
      expect(proposal.hunks.value.map((h) => h.state)).toEqual(['pending', 'refused'])
      expect(proposal.hunks.value[1].error.message).toBeTruthy()
    })

    it('shows nothing when the server has no waiting proposal, or it cannot be read', async () => {
      const { wrapper, proposal } = await openWith(null)
      expect(proposal.hunks.value).toEqual([])
      expect(wrapper.find('[data-test="wfab-proposal"]').exists()).toBe(false)
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      apiMock.getWaitingWorkflowProposal.mockRejectedValueOnce(new Error('offline'))
      store.current.conversationId = OTHER_CHAT
      await flushPromises()
      expect(wrapper.find('[data-test="wfab-proposal"]').exists()).toBe(false)
      expect(warn).toHaveBeenCalled()
      warn.mockRestore()
    })

    it('shows nothing for a proposal accepted and saved, and tells the server it is answered', async () => {
      const doc = realDoc(
        [{ id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, data: {} }, { id: 'n1', type: 'logic.delay', position: { x: 300, y: 0 }, data: { label: 'Wait' } }],
        [{ id: 'e1', source: 't', target: 'n1' }])
      const { wrapper, proposal } = await openWith(waiting('wfp_new'), doc)
      expect(proposal.hunks.value).toEqual([])
      expect(wrapper.find('[data-test="wfab-proposal"]').exists()).toBe(false)
      expect(apiMock.saveWorkflowProposalDecisions).toHaveBeenCalledWith(GRAPH, 'wfp_new', ['accepted', 'accepted'])
    })

    it('shows nothing for a proposal of another workflow', async () => {
      const { wrapper } = await openWith(waiting('wfp_new', { graph_id: OTHER_GRAPH }))
      expect(wrapper.find('[data-test="wfab-proposal"]').exists()).toBe(false)
    })

    it('saves every answer on the server: one change, then the rest', async () => {
      const { wrapper } = await openWith(waiting('wfp_new'))
      await wrapper.get('[data-test="wfab-reject-all"]').trigger('click')
      await flushPromises()
      expect(apiMock.saveWorkflowProposalDecisions).toHaveBeenCalledTimes(1)
      expect(apiMock.saveWorkflowProposalDecisions).toHaveBeenLastCalledWith(GRAPH, 'wfp_new', ['rejected', 'rejected'])
      expect(proposalKeys()).toEqual([])
    })

    it('a change made while a save is in flight is sent, as it then stands, when that save returns', async () => {
      const { proposal } = await openWith(waiting('wfp_new'))
      let release
      apiMock.saveWorkflowProposalDecisions.mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))
      proposal.reject(1)
      await flushPromises()
      proposal.reject(0)
      await flushPromises()
      expect(apiMock.saveWorkflowProposalDecisions).toHaveBeenCalledTimes(1)
      expect(apiMock.saveWorkflowProposalDecisions).toHaveBeenLastCalledWith(GRAPH, 'wfp_new', ['pending', 'rejected'])
      release({ data: {} })
      await flushPromises()
      expect(apiMock.saveWorkflowProposalDecisions).toHaveBeenCalledTimes(2)
      expect(apiMock.saveWorkflowProposalDecisions).toHaveBeenLastCalledWith(GRAPH, 'wfp_new', ['rejected', 'rejected'])
    })

    it('a failed save keeps the card working and is retried with the next change', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { wrapper, proposal } = await openWith(waiting('wfp_new'))
      apiMock.saveWorkflowProposalDecisions.mockRejectedValueOnce(new Error('offline'))
      proposal.reject(1)
      await flushPromises()
      expect(warn).toHaveBeenCalled()
      expect(wrapper.get('[data-test="wfab-pending-count"]').text()).toBe('1 waiting')
      proposal.reject(0)
      await flushPromises()
      expect(apiMock.saveWorkflowProposalDecisions).toHaveBeenLastCalledWith(GRAPH, 'wfp_new', ['rejected', 'rejected'])
      warn.mockRestore()
    })

    it('a live proposal is saved from what the server wrote: only a change of state is sent', async () => {
      const { proposal } = await openWith(null)
      store.current.surfaceHandler({ type: 'workflow_proposal', graph_id: GRAPH, proposal_id: 'wfp_live', operations: OPS,
        errors: [{ node_id: '', path: 'operations[1]', code: 'operation.invalid', message: 'No.' }] })
      await flushPromises()
      expect(proposal.hunks.value.map((h) => h.state)).toEqual(['pending', 'refused'])
      expect(apiMock.saveWorkflowProposalDecisions).not.toHaveBeenCalled()    // the server already holds these
      proposal.reject(0)
      await flushPromises()
      expect(apiMock.saveWorkflowProposalDecisions).toHaveBeenCalledWith(GRAPH, 'wfp_live', ['rejected', 'refused'])
    })
  })

  it('Esc asks the page to close the panel', async () => {
    const { wrapper } = mountBar()
    await wrapper.get('[data-test="wf-agent-bar"]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('update:open')[0]).toEqual([false])
  })
})

describe('WfAgentBar, a panel made to chat and work in (ADM-1471)', () => {
  it('draws the conversation in order: the person\'s message, then the agent\'s reply, newest last', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    store.current.messages = [
      { id: 1, role: 'user', content: 'Send me the news every morning' },
      { id: 2, role: 'assistant', content: 'I proposed a schedule and a Slack step.' },
      { id: 3, role: 'user', content: 'Use email instead' },
    ]
    await nextTick()
    expect(wrapper.findAll('.stub-msg .stub-text').map((n) => n.text())).toEqual([
      'Send me the news every morning', 'I proposed a schedule and a Slack step.', 'Use email instead',
    ])
  })

  it('the composer is the box and Send only: no Chat/Work switch and no agent picker; the model sits in the header', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    const composer = wrapper.findComponent({ name: 'ChatComposer' })
    expect(composer.props('minimal')).toBe(true)
    expect(wrapper.findComponent({ name: 'EmbeddedChat' }).props()).toMatchObject({ agentId: WORKFLOW_AGENT, superAgent: false, minimalComposer: true, foldDetails: true, tasksInline: true })
    const settings = wrapper.findComponent({ name: 'AgentModelPicker' })
    expect(settings.exists()).toBe(true)
    expect(settings.props()).toMatchObject({ agentId: WORKFLOW_AGENT, icon: true, placement: 'down' })
    expect(wrapper.find('.wfab-head [data-test="model-settings"]').exists()).toBe(true)
  })

  it('the agent\'s progress is one line in the conversation, not a card above the box', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    Object.assign(store.current, { messages: [{ id: 1, role: 'user' }, { id: 2, role: 'assistant' }], todos: [{ content: 'Test the workflow', status: 'in_progress' }] })
    await nextTick()
    const line = wrapper.get('[data-test="msg-2"] [data-test="shared-tasks"]')
    expect(line.attributes('data-line')).toBe('true')
    expect(wrapper.findAll('[data-test="shared-tasks"]')).toHaveLength(1)
  })

  it('is resized from its right edge, and keeps the width in this browser', async () => {
    const { wrapper } = mountBar()
    const panel = wrapper.get('[data-test="wf-agent-bar"]')
    expect(panel.attributes('style')).toContain('width: 440px')
    const edge = wrapper.get('[data-test="wfab-resize"]')
    expect(edge.attributes('role')).toBe('separator')
    expect(edge.attributes('aria-orientation')).toBe('vertical')
    expect(edge.attributes('tabindex')).toBe('0')
    await edge.trigger('keydown', { key: 'ArrowRight', shiftKey: true })
    expect(edge.attributes('aria-valuenow')).toBe('504')
    expect(localStorage.getItem('aadml.workflow.builderPanelWidth')).toBe('504')

    // Dragging the edge: the pointer's way right is the panel's growth.
    edge.element.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { clientX: 500, button: 0 }))
    window.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 440 }))
    window.dispatchEvent(new Event('pointerup'))
    await nextTick()
    expect(edge.attributes('aria-valuenow')).toBe('444')
    expect(localStorage.getItem('aadml.workflow.builderPanelWidth')).toBe('444')

    // Never narrower than its minimum; opened again, it has the width it was left at.
    await edge.trigger('keydown', { key: 'Home' })
    expect(localStorage.getItem('aadml.workflow.builderPanelWidth')).toBe('340')
    wrapper.unmount()
    store.current = makeStore()
    const again = mountBar().wrapper
    expect(again.get('[data-test="wf-agent-bar"]').attributes('style')).toContain('width: 340px')
    await again.get('[data-test="wfab-resize"]').trigger('dblclick')
    expect(localStorage.getItem('aadml.workflow.builderPanelWidth')).toBe('440')
  })

  it('Esc meant for the model menu leaves the panel open', async () => {
    const { wrapper } = mountBar()
    await flushPromises()
    await wrapper.get('[data-test="model-settings"]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('update:open')).toBeUndefined()
  })
})
