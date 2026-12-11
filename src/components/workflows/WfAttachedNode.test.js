// @vitest-environment jsdom
// An AI Agent card's Model / Memory / Tools ports and the attached cards (ADM-1471 part A).
import { describe, it, expect, vi } from 'vitest'
import { h } from 'vue'
import { mount } from '@vue/test-utils'

vi.mock('@xyflow/vue', () => ({
  Handle: {
    name: 'Handle', props: ['id', 'type', 'position', 'isConnectable'],
    render() { return h('span', { class: ['vf-handle', `vf-handle--${this.type}`], 'data-handle': this.id ?? '', 'data-position': this.position, 'data-connectable': String(this.isConnectable) }) },
  },
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
  NodeToolbar: { name: 'NodeToolbar', props: ['isVisible', 'position', 'offset'], render() { return this.isVisible ? h('div', { class: 'vf-toolbar' }, this.$slots.default?.()) : null } },
}))
vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', props: ['icon'], render() { return h('i', { 'data-icon': this.icon }) } } }))

const { default: WfNode } = await import('./WfNode.vue')
const { default: WfAttachedNode } = await import('./WfAttachedNode.vue')
const { WF_CANVAS } = await import('./wfCanvasContext')
// Agents, knowledge bases and MCP servers are named by their UUIDs (ADM-1452).
const AGENT = '00000000-0000-4000-8000-000000000003'
const KB_HANDBOOK = '00000000-0000-4000-8000-000000000001'
const KB_FAQ = '00000000-0000-4000-8000-000000000002'
const SHOP_SERVER = '00000000-0000-4000-8000-000000000005'

function ctxWith(view = {}, extra = {}) {
  return {
    nodeView: () => ({ state: 'configured', issue: '', error: '', mark: null, hunk: null, ghost: false, readOnly: false, running: false, connected: new Set(), ...view }),
    edgeView: () => ({}),
    singleSelected: () => false,
    open: vi.fn(), pick: vi.fn(), testUntil: vi.fn(), rename: vi.fn(), duplicate: vi.fn(), remove: vi.fn(), toggleOff: vi.fn(), accept: vi.fn(), reject: vi.fn(),
    attach: vi.fn(), portFree: () => true, attachedTo: () => 'agent', attachedIssues: () => [],
    ...extra,
  }
}
const mountWith = (comp, props, ctx) => mount(comp, { props: { id: 'n1', ...props }, global: { provide: { [WF_CANVAS]: ctx } } })

describe('an AI Agent card has four labelled ports underneath', () => {
  it('Model, Memory, Tools and Skills on the bottom edge, each with a +; other cards have none', () => {
    const ctx = ctxWith()
    const w = mountWith(WfNode, { type: 'agent.run', data: { prompt: 'p', agent_id: AGENT } }, ctx)
    const ports = w.findAll('.vf-handle--target').filter((x) => x.attributes('data-handle').startsWith('ai_'))
    expect(ports.map((p) => [p.attributes('data-handle'), p.attributes('data-position')])).toEqual([
      ['ai_model', 'bottom'], ['ai_memory', 'bottom'], ['ai_tool', 'bottom'], ['ai_skill', 'bottom'],
    ])
    expect(w.findAll('.wf-ai-port-label').map((x) => x.text())).toEqual(['Model', 'Memory', 'Tools', 'Skills'])
    expect(w.find('.wf-node').classes()).toContain('has-ai-ports')
    expect(w.findAll('.wf-plus--ai')).toHaveLength(4)
    for (const type of ['llm.call', 'action.tool', 'action.http']) {
      const other = mountWith(WfNode, { type, data: {} }, ctxWith())
      expect(other.find('.wf-ai-port-label').exists()).toBe(false)
      expect(other.find('[data-handle^="ai_"]').exists()).toBe(false)
    }
  })

  it('a + adds to its port; a full Model port has no + and takes no connection', async () => {
    const ctx = ctxWith({}, { portFree: (_a, port) => port !== 'ai_model' })
    const w = mountWith(WfNode, { type: 'agent.run', data: { prompt: 'p', agent_id: AGENT } }, ctx)
    expect(w.find('[data-port="ai_model"]').exists()).toBe(false)
    expect(w.find('[data-handle="ai_model"]').attributes('data-connectable')).toBe('false')
    await w.find('[data-port="ai_tool"]').trigger('click')
    expect(ctx.attach).toHaveBeenCalledWith('n1', 'ai_tool')
    expect(w.find('[data-port="ai_memory"]').attributes('aria-label')).toMatch(/^Add a memory to /)
    // ADM-1549: the Skills + adds to the Skills port.
    await w.find('[data-port="ai_skill"]').trigger('click')
    expect(ctx.attach).toHaveBeenCalledWith('n1', 'ai_skill')
    expect(w.find('[data-port="ai_skill"]').attributes('aria-label')).toMatch(/^Add a skill to /)
  })

  it('a read-only viewer sees the ports but no +', () => {
    const w = mountWith(WfNode, { type: 'agent.run', data: { prompt: 'p', agent_id: AGENT } }, ctxWith({ readOnly: true }))
    expect(w.findAll('.wf-ai-port-label')).toHaveLength(4)
    expect(w.find('.wf-plus--ai').exists()).toBe(false)
  })
})

describe('an attached card', () => {
  it('one handle on its top, a title and its badge line, and never a run state', () => {
    const w = mountWith(WfAttachedNode, { type: 'ai.memory', data: { mode: 'conversation', key: '{{trigger.chat_id}}', turns: 12 } }, ctxWith({ state: 'succeeded' }))
    const handles = w.findAll('.vf-handle')
    expect(handles.map((x) => [x.attributes('data-handle'), x.attributes('data-position')])).toEqual([['attach', 'top']])
    expect(w.find('.wf-att__badge').text()).toBe('Last 12 turns')
    expect(w.find('.wf-node__status').exists()).toBe(false)
    expect(w.find('.wf-att').classes()).not.toContain('is-succeeded')
  })

  it('a knowledge base, database or MCP server Tool node: its own icon, its label and one line of what it gives', () => {
    const card = (data) => mountWith(WfAttachedNode, { type: 'ai.tool', data }, ctxWith())
    const kb = card({ tool_type: 'kb', label: 'Docs', kb_ids: [KB_HANDBOOK, KB_FAQ], kb_names: ['Handbook', 'FAQ'] })
    expect(kb.find('.wf-att__tile i').attributes('data-icon')).toBe('lucide:book-open')
    expect(kb.find('.wf-att__title').text()).toBe('Docs')
    expect(kb.find('.wf-att__badge').text()).toBe('Handbook, FAQ')
    const db = card({ tool_type: 'database', label: 'Orders', connection_id: 'c1', connection_name: 'Orders DB', tables: ['users', 'sales.orders'], allow_writes: true })
    expect(db.find('.wf-att__tile i').attributes('data-icon')).toBe('lucide:database')
    expect(db.find('.wf-att__badge').text()).toBe('Orders DB · 2 tables · writes')
    const srv = card({ tool_type: 'mcp_server', label: 'Shop', server_id: SHOP_SERVER, server_name: 'Shop', tools: ['list_orders'] })
    expect(srv.find('.wf-att__tile i').attributes('data-icon')).toBe('lucide:server')
    expect(srv.find('.wf-att__badge').text()).toBe('Shop · 1 tool')
    const empty = card({ tool_type: 'mcp_server', label: 'MCP server', server_id: null, tools: 'all' })
    expect(empty.find('.wf-att__badge').classes()).toContain('is-setup')
    expect(empty.find('.wf-att__badge').text()).toBe('Needs setup')
  })

  it('a Skill node (ADM-1549): its book icon, the skill\'s name as its title, and "Skill" under it', () => {
    const w = mountWith(WfAttachedNode, { type: 'ai.skill', data: { skill_id: '00000000-0000-4000-8000-000000000009', name: 'Release notes' } }, ctxWith())
    expect(w.find('.wf-att__tile i').attributes('data-icon')).toBe('lucide:book-open-check')
    expect(w.find('.wf-att__title').text()).toBe('Release notes')
    expect(w.find('.wf-att__badge').text()).toBe('Skill')
    const empty = mountWith(WfAttachedNode, { type: 'ai.skill', data: { skill_id: null, name: '' } }, ctxWith())
    expect(empty.find('.wf-att__badge').text()).toBe('Needs setup')
  })

  it('marks a node that is not plugged into an agent (the builder\'s own check), in words too', () => {
    const msg = "Connect this node to an AI Agent's Tools port."
    const w = mountWith(WfAttachedNode, { type: 'ai.tool', data: { tool_type: 'action.tool', tool: 'X' } }, ctxWith({}, { attachedTo: () => null, attachedIssues: () => [msg] }))
    expect(w.find('.wf-att').classes()).toContain('is-invalid')
    expect(w.find('.wf-att__problem').exists()).toBe(true)
    expect(w.find('.wf-sr').text()).toBe(`Problem: ${msg}`)
    expect(w.find('[data-handle="attach"]').attributes('data-connectable')).toBe('true')
  })

  it('the server\'s finding wins over the builder\'s own', () => {
    const w = mountWith(WfAttachedNode, { type: 'ai.tool', data: { tool_type: 'action.tool' } }, ctxWith({ issue: 'From the server.' }, { attachedIssues: () => ['Mine.'] }))
    expect(w.find('.wf-sr').text()).toBe('Problem: From the server.')
  })

  it('its toolbar opens, renames and deletes it (no test, no turn off)', async () => {
    const ctx = ctxWith()
    const w = mountWith(WfAttachedNode, { type: 'ai.model', data: {}, selected: true }, { ...ctx, singleSelected: () => true })
    const labels = w.findAll('.vf-toolbar button').map((b) => b.attributes('aria-label'))
    expect(labels).toEqual(['Open Model', 'Rename Model', 'Delete Model'].map((l) => l.replace('Model', w.find('.wf-att__title').text())))
    await w.find('.vf-toolbar button').trigger('click')
    expect(ctx.open).toHaveBeenCalledWith('n1')
  })
})
