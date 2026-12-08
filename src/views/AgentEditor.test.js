// @vitest-environment jsdom
// The agent editor's save path, pinned.
//
// Each case below was a live defect in the wizard: opening a step re-sent a list nobody touched, tools
// picked before the first save were thrown away, a refused save said only "Failed to save", the header
// Save posted a nameless agent, and the stepper opened steps that then called /agents/undefined/….
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { reactive, nextTick } from 'vue'

const api = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), patch: vi.fn(),
  getCurrentUser: vi.fn(), publishAgent: vi.fn(), pauseAgent: vi.fn(), unpauseAgent: vi.fn(),
}))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
const routeBox = vi.hoisted(() => ({ route: null }))

vi.mock('../services/api', () => ({ default: api }))
vi.mock('@/composables/useNotify', () => ({ notify }))
vi.mock('vue-router', () => ({ useRoute: () => routeBox.route, useRouter: () => router }))

import AgentEditor from './AgentEditor.vue'

// Every step is a stub that only receives the editor's agent — the steps have their own tests, and the
// stub is how a case edits the draft the way a real step would (by mutating the prop).
const step = (cls) => ({ props: ['agent', 'isNew', 'saveFirst'], template: `<div class="${cls}" />` })
const stubs = {
  AgentIdentityStep: step('s-identity'), DefineBrainStep: step('s-brain'), KnowledgeToolsStep: step('s-tools'),
  SubAgentsStep: step('s-team'), SkillsStep: step('s-skills'), CredentialsStep: step('s-credentials'),
  AutonomySafetyStep: step('s-autonomy'), ScopeAssistantStep: step('s-scope'), TestPublishMonitorStep: step('s-final'),
}

const AGENT = '00000000-0000-4000-8000-000000000007'
const NEW_AGENT = '00000000-0000-4000-8000-000000000012'
const ADMIN_AGENT = '00000000-0000-4000-8000-000000000030'
const PUBLISHED_AGENT = '00000000-0000-4000-8000-000000000031'
const MISSING_AGENT = '00000000-0000-4000-8000-000000000099'
const TOOL_1 = '00000000-0000-4000-8000-000000000001'
const TOOL_2 = '00000000-0000-4000-8000-000000000002'
const TOOL_4 = '00000000-0000-4000-8000-000000000004'
const TOOL_6 = '00000000-0000-4000-8000-000000000006'
const KNOWLEDGE_5 = '00000000-0000-4000-8000-000000000005'
const SUB_AGENT_9 = '00000000-0000-4000-8000-000000000009'
const SUB_AGENT_11 = '00000000-0000-4000-8000-000000000011'
const SKILL_3 = '00000000-0000-4000-8000-000000000003'

const SERVER_AGENT = {
  id: AGENT, name: 'Lead Intake', description: 'd', agent_policy: { risk_ceiling: 'high' },
  tools: [{ id: TOOL_1 }, { id: TOOL_2 }], knowledge_sources: [{ id: KNOWLEDGE_5 }], sub_agents: [{ id: SUB_AGENT_9, name: 'x' }], skills: [{ id: SKILL_3 }],
  knowledge_files: [], web_intelligence: { mode: 'auto' }, updated_at: '2026-10-01T00:00:00Z',
}

async function mountEditor({ id = null, query = {}, path = null, staff = false } = {}) {
  routeBox.route = reactive({
    path: path || (id ? `/dashboard/agents/${id}/editor` : '/dashboard/agents/new'),
    params: id ? { id: String(id) } : {},
    query,
  })
  api.getCurrentUser.mockResolvedValue({ data: { user: { is_staff: staff } } })
  const w = mount(AgentEditor, { global: { stubs } })
  await flushPromises()
  return w
}

const button = (w, text) => w.findAll('button').find(b => b.text().trim().startsWith(text))
// The steps sit inside <KeepAlive>, which shares its child's root element, so a CSS selector finds the
// KeepAlive instead: look the step up by its stub, and take the one on screen (kept steps are detached).
const stepStub = (w, cls) => {
  const def = Object.values(stubs).find(d => d.template.includes(`"${cls}"`))
  return w.findAllComponents(def).find(c => c.exists() && w.element.contains(c.element))
}
const draft = (w, cls) => stepStub(w, cls).props('agent')
const onStep = (w, cls) => w.find(`.${cls}`).exists()

beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockResolvedValue({ data: JSON.parse(JSON.stringify(SERVER_AGENT)) })
  api.patch.mockImplementation((url, body) => Promise.resolve({ data: { ...SERVER_AGENT, ...body } }))
})

describe('AgentEditor — an existing agent', () => {
  it('reads and saves the agent by the UUID in its route, as the string it is (ADM-1452)', async () => {
    const w = await mountEditor({ id: AGENT })
    expect(api.get).toHaveBeenCalledWith(`/agents/${AGENT}/`)
    expect(draft(w, 's-identity').id).toBe(AGENT)
    draft(w, 's-identity').name = 'Renamed'
    await button(w, 'Save').trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith(`/agents/${AGENT}/`, { name: 'Renamed' })
    expect(api.get.mock.calls.map((c) => String(c[0])).join(' ')).not.toMatch(/NaN|\/agents\/\d+\//)
  })

  it('derives all four id lists on load, so a save with no edits sends nothing', async () => {
    const w = await mountEditor({ id: AGENT })
    const a = draft(w, 's-identity')
    expect(a.tool_ids).toEqual([TOOL_1, TOOL_2])
    expect(a.knowledge_source_ids).toEqual([KNOWLEDGE_5])
    expect(a.sub_agent_ids).toEqual([SUB_AGENT_9])
    expect(a.skill_ids).toEqual([SKILL_3])

    // What Team / Skills / Knowledge used to do on mount — it must no longer count as an edit.
    a.sub_agent_ids = a.sub_agents.map(s => s.id)
    a.skill_ids = a.skills.map(s => s.id)
    await button(w, 'Save').trigger('click')
    await flushPromises()
    expect(api.patch).not.toHaveBeenCalled()
    expect(notify.success).toHaveBeenCalledWith('Saved')
  })

  it('never sends a key the server only returns', async () => {
    const w = await mountEditor({ id: AGENT })
    const a = draft(w, 's-identity')
    a.name = 'Renamed'
    a.web_intelligence = { mode: 'engines_only' }       // WebIntelligenceCard writes this back
    a.sub_agents = [{ id: SUB_AGENT_9, name: 'renamed teammate' }]
    a.skills = []
    await button(w, 'Save').trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledTimes(1)
    expect(api.patch).toHaveBeenCalledWith(`/agents/${AGENT}/`, { name: 'Renamed' })
  })

  it('shows the server reason for a refused save', async () => {
    const w = await mountEditor({ id: AGENT })
    draft(w, 's-identity').name = 'Taken'
    api.patch.mockRejectedValueOnce({ response: { status: 400, data: { name: ['An agent with this name already exists.'] } } })
    await button(w, 'Save').trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('An agent with this name already exists.')

    api.patch.mockRejectedValueOnce({ response: { status: 403, data: { detail: 'Not your agent.' } } })
    await button(w, 'Save').trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenLastCalledWith('Not your agent.')

    api.patch.mockRejectedValueOnce({ response: { status: 400, data: { default_model: ['Invalid pk "9".'] } } })
    await button(w, 'Save').trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenLastCalledWith('default_model: Invalid pk "9".')

    api.patch.mockRejectedValueOnce(new Error('network'))
    await button(w, 'Save').trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenLastCalledWith('Failed to save')
  })

  it('names the footer button after the step that actually comes next', async () => {
    const w = await mountEditor({ id: AGENT, query: { step: 'tools' } })
    expect(button(w, 'Continue').text()).toContain('Continue to Team')

    const plain = await mountEditor({ id: AGENT, query: { step: 'autonomy' } })
    expect(button(plain, 'Continue').text()).toContain('Continue to Final')

    const staff = await mountEditor({ id: AGENT, query: { step: 'autonomy' }, staff: true })
    expect(button(staff, 'Continue').text()).toContain('Continue to Scope')
  })

  it('opens ?step=scope once the user is known to be staff', async () => {
    const w = await mountEditor({ id: AGENT, query: { step: 'scope' }, staff: true })
    expect(onStep(w, 's-scope')).toBe(true)

    const notStaff = await mountEditor({ id: AGENT, query: { step: 'scope' }, staff: false })
    expect(onStep(notStaff, 's-identity')).toBe(true)
  })

  it('keeps ?step= in the URL in step with the step on screen', async () => {
    // Opened at ?step=brain; it used to stay "brain" however far the user moved, so a refresh went back.
    const w = await mountEditor({ id: AGENT, query: { step: 'brain' } })
    expect(onStep(w, 's-brain')).toBe(true)
    expect(router.replace).not.toHaveBeenCalled()             // already says so — nothing to write
    await button(w, 'Continue').trigger('click')
    await flushPromises()
    expect(onStep(w, 's-tools')).toBe(true)
    expect(router.replace).toHaveBeenLastCalledWith({ path: `/dashboard/agents/${AGENT}/editor`, query: { step: 'tools' } })
  })

  it('records what a step saved for itself as server state, not as a pending edit', async () => {
    const w = await mountEditor({ id: AGENT, query: { step: 'team' } })
    const team = stepStub(w, 's-team')
    const a = team.props('agent')
    a.sub_agent_ids = [SUB_AGENT_9, SUB_AGENT_11]
    a.sub_agents = [{ id: SUB_AGENT_9, name: 'x' }, { id: SUB_AGENT_11, name: 'y' }]
    team.vm.$emit('saved', { sub_agent_ids: a.sub_agent_ids, sub_agents: a.sub_agents })
    await nextTick()
    await button(w, 'Save').trigger('click')
    await flushPromises()
    expect(api.patch).not.toHaveBeenCalled()
  })
})

describe('AgentEditor — a new agent', () => {
  it('does not POST a nameless agent from the header Save', async () => {
    const w = await mountEditor()
    await button(w, 'Save').trigger('click')
    await flushPromises()
    expect(api.post).not.toHaveBeenCalled()
    expect(notify.warning).toHaveBeenCalledWith('Please name your agent first.')
  })

  it('does not open a later step before the agent exists', async () => {
    const w = await mountEditor()
    await w.findAll('nav button')[2].trigger('click')        // Knowledge & Tools
    expect(onStep(w, 's-identity')).toBe(true)
    expect(notify.warning).toHaveBeenCalledTimes(1)
    expect(api.get).not.toHaveBeenCalled()

    // …and a ?step= on the "new" URL is ignored for the same reason.
    const deep = await mountEditor({ query: { step: 'tools' } })
    expect(onStep(deep, 's-identity')).toBe(true)
  })

  it('creates without tool_ids, then sends the picked tools, and carries the next step in the URL', async () => {
    const w = await mountEditor()
    const a = draft(w, 's-identity')
    a.name = 'Fresh'
    a.tool_ids = [TOOL_4, TOOL_6]                                       // a template's tools
    api.post.mockResolvedValue({ data: { id: NEW_AGENT, name: 'Fresh', tools: [], knowledge_sources: [], sub_agents: [], skills: [] } })
    api.patch.mockResolvedValue({ data: { id: NEW_AGENT, name: 'Fresh', tools: [{ id: TOOL_4 }, { id: TOOL_6 }] } })

    await button(w, 'Create Agent').trigger('click')
    await flushPromises()

    expect(api.post).toHaveBeenCalledTimes(1)
    expect(api.post.mock.calls[0][0]).toBe('/agents/')
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('tool_ids')
    expect(api.patch).toHaveBeenCalledWith(`/agents/${NEW_AGENT}/`, { tool_ids: [TOOL_4, TOOL_6] })
    expect(router.replace).toHaveBeenCalledWith({ path: `/dashboard/agents/${NEW_AGENT}/editor`, query: { step: 'brain' } })
    expect(onStep(w, 's-brain')).toBe(true)
    expect(draft(w, 's-brain').tool_ids).toEqual([TOOL_4, TOOL_6])
    expect(notify.warning).not.toHaveBeenCalled()
  })

  it('keeps the created agent and says so when its tools cannot be added', async () => {
    const w = await mountEditor()
    const a = draft(w, 's-identity')
    a.name = 'Fresh'
    a.tool_ids = [TOOL_4, TOOL_6]
    api.post.mockResolvedValue({ data: { id: NEW_AGENT, name: 'Fresh', tools: [] } })
    api.patch.mockRejectedValue({ response: { status: 400, data: { tool_ids: ['nope'] } } })

    await button(w, 'Create Agent').trigger('click')
    await flushPromises()

    expect(onStep(w, 's-brain')).toBe(true)
    const created = draft(w, 's-brain')
    expect(created.id).toBe(NEW_AGENT)
    expect(created.tool_ids).toEqual([])                      // the server's list, not the lost picks
    expect(notify.warning).toHaveBeenCalledTimes(1)
    expect(notify.warning.mock.calls[0][0]).toMatch(/created.*tools could not be added.*Knowledge & Tools/)
    expect(notify.error).not.toHaveBeenCalled()
  })

  it('a plain Save on a new agent stays on the step it was pressed on', async () => {
    const w = await mountEditor()
    draft(w, 's-identity').name = 'Fresh'
    api.post.mockResolvedValue({ data: { id: NEW_AGENT, name: 'Fresh', tools: [] } })
    await button(w, 'Save').trigger('click')
    await flushPromises()
    expect(api.patch).not.toHaveBeenCalled()                  // no tools were picked
    expect(router.replace).toHaveBeenCalledWith({ path: `/dashboard/agents/${NEW_AGENT}/editor`, query: { step: 'identity' } })
    expect(onStep(w, 's-identity')).toBe(true)
  })

  it('publishes a new agent before moving to its own URL', async () => {
    // "Configure / Publish" on a brand-new agent: the route replace rebuilds the editor, and the rebuilt
    // one loads the agent as it is THEN — so the publish has to land first, or it shows Draft.
    const w = await mountEditor()
    draft(w, 's-identity').name = 'Fresh'
    api.post.mockResolvedValue({ data: { id: PUBLISHED_AGENT, name: 'Fresh', tools: [] } })
    const order = []
    api.publishAgent.mockImplementation(async () => { order.push('publish'); return { data: { publish_status: 'published' } } })
    router.replace.mockImplementation(() => { order.push('route') })
    await button(w, 'Configure / Publish').trigger('click')
    await flushPromises()
    expect(api.publishAgent).toHaveBeenCalledWith(PUBLISHED_AGENT)
    expect(order).toEqual(['publish', 'route'])
    expect(router.replace).toHaveBeenCalledWith({ path: `/dashboard/agents/${PUBLISHED_AGENT}/editor`, query: { step: 'identity' } })
  })

  it('opens on the carried step when the shell rebuilds the editor after create', async () => {
    // What the dashboard shell does: the replaced path is a new key, so a brand-new editor mounts on it.
    const w = await mountEditor({ id: NEW_AGENT, query: { step: 'brain' } })
    expect(onStep(w, 's-brain')).toBe(true)
    expect(api.get).toHaveBeenCalledWith(`/agents/${NEW_AGENT}/`)
  })

  it('stays inside the admin shell', async () => {
    const w = await mountEditor({ path: '/admin-dashboard/agents/new' })
    draft(w, 's-identity').name = 'Sys'
    api.post.mockResolvedValue({ data: { id: ADMIN_AGENT, name: 'Sys', tools: [] } })
    await button(w, 'Create Agent').trigger('click')
    await flushPromises()
    expect(router.replace).toHaveBeenCalledWith({ path: `/admin-dashboard/agents/${ADMIN_AGENT}/editor`, query: { step: 'brain' } })
  })
})

describe('AgentEditor — a failed load is not a new agent (F-H11)', () => {
  it('shows the error with Retry, renders no step, and offers no Save that would create a duplicate', async () => {
    api.get.mockRejectedValueOnce({ response: { status: 500, data: {} } })
    const w = await mountEditor({ id: AGENT })
    expect(w.text()).toContain("Couldn't load this agent")
    for (const cls of ['s-identity', 's-brain', 's-tools', 's-final']) expect(onStep(w, cls)).toBe(false)
    expect(w.find('nav').exists()).toBe(false)
    expect(button(w, 'Save')).toBeUndefined()
    expect(button(w, 'Configure / Publish')).toBeUndefined()
    expect(api.post).not.toHaveBeenCalled()

    // Retry loads it for real.
    await button(w, 'Retry').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(onStep(w, 's-identity')).toBe(true)
    expect(draft(w, 's-identity').id).toBe(AGENT)
  })

  it('says when the agent does not exist', async () => {
    api.get.mockRejectedValueOnce({ response: { status: 404, data: {} } })
    const w = await mountEditor({ id: MISSING_AGENT })
    expect(w.text()).toMatch(/does not exist/)
  })
})

describe('AgentEditor — Publish runs once per click (F-M13)', () => {
  it('a double click publishes once, and the button shows progress while it runs', async () => {
    const w = await mountEditor({ id: AGENT })
    let release
    api.publishAgent.mockImplementation(() => new Promise((r) => { release = r }))
    const btn = button(w, 'Configure / Publish')
    await btn.trigger('click')
    await flushPromises()
    await btn.trigger('click')
    await flushPromises()
    expect(api.publishAgent).toHaveBeenCalledTimes(1)
    expect(button(w, 'Publishing').attributes('disabled')).toBeDefined()
    release({ data: { publish_status: 'published' } })
    await flushPromises()
    expect(button(w, 'Configure / Publish').attributes('disabled')).toBeUndefined()
  })
})

describe('AgentEditor — steps are kept, not remounted (Phase 5 item 4)', () => {
  it('going back to a step reuses its instance', async () => {
    const mounted = vi.fn()
    const counting = { props: ['agent'], template: '<div class="s-brain" />', mounted }
    routeBox.route = reactive({ path: `/dashboard/agents/${AGENT}/editor`, params: { id: AGENT }, query: { step: 'brain' } })
    api.getCurrentUser.mockResolvedValue({ data: { user: { is_staff: false } } })
    const w = mount(AgentEditor, { global: { stubs: { ...stubs, DefineBrainStep: counting } } })
    await flushPromises()
    expect(mounted).toHaveBeenCalledTimes(1)
    await button(w, 'Continue').trigger('click')            // → tools
    await flushPromises()
    await button(w, 'Back').trigger('click')                // → brain again
    await flushPromises()
    expect(onStep(w, 's-brain')).toBe(true)
    expect(mounted).toHaveBeenCalledTimes(1)
  })
})
