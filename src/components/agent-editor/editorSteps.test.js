// @vitest-environment jsdom
// The agent editor's steps — the behaviours that were wrong in each one, pinned.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { reactive, nextTick, computed } from 'vue'

afterEach(() => { vi.unstubAllGlobals() })

const api = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), patch: vi.fn(),
  listAgentTemplates: vi.fn(),
  getAgentGuardrails: vi.fn(), getBudgets: vi.fn(), createBudget: vi.fn(), getAgentActionUsage: vi.fn(),
  getAgentMonitoring: vi.fn(), publishAgent: vi.fn(), rollbackAgent: vi.fn(),
  getAgentWebIntelligence: vi.fn(), getWebSearchModels: vi.fn(), probeWebSearchModel: vi.fn(),
  updateAgentWebIntelligence: vi.fn(),
  getMemorySettings: vi.fn(), getAgentMemoryDigest: vi.fn(), getAgentMemory: vi.fn(),
}))
const tenancyApi = vi.hoisted(() => ({ getAllWorkspaces: vi.fn() }))
const credentialsApi = vi.hoisted(() => ({ listGlobal: vi.fn(), assign: vi.fn(), detach: vi.fn() }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
const confirm = vi.hoisted(() => vi.fn())
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))

vi.mock('../../services/api', () => ({ default: api }))
vi.mock('../../services/tenancyApi', () => ({ default: tenancyApi }))
vi.mock('../../services/toolsApi', () => ({ credentialsApi }))
vi.mock('@/composables/useNotify', () => ({ notify }))
vi.mock('@/composables/useConfirm', () => ({ confirm, useConfirm: () => confirm }))
vi.mock('vue-router', () => ({
  useRouter: () => router, useRoute: () => ({ params: {}, query: {}, path: '/' }),
  RouterLink: { template: '<a><slot/></a>' },
}))

import AgentIdentityStep from './AgentIdentityStep.vue'
import AutonomySafetyStep from './AutonomySafetyStep.vue'
import CredentialsStep from './CredentialsStep.vue'
import DefineBrainStep from './DefineBrainStep.vue'
import KnowledgeToolsStep from './KnowledgeToolsStep.vue'
import ScopeAssistantStep from './ScopeAssistantStep.vue'
import SkillsStep from './SkillsStep.vue'
import SubAgentsStep from './SubAgentsStep.vue'
import TestPublishMonitorStep from './TestPublishMonitorStep.vue'
import WebIntelligenceCard from './WebIntelligenceCard.vue'
import { provideEditorShell } from '../../composables/editorShell'
const AGENT = '00000000-0000-4000-8000-000000000001'
const AGENT_2 = '00000000-0000-4000-8000-000000000002'
const AGENT_3 = '00000000-0000-4000-8000-000000000003'
const AGENT_4 = '00000000-0000-4000-8000-000000000004'
const AGENT_7 = '00000000-0000-4000-8000-000000000007'
const AGENT_8 = '00000000-0000-4000-8000-000000000008'
const AGENT_9 = '00000000-0000-4000-8000-000000000009'
const AGENT_3052 = '00000000-0000-4000-8000-000000003052'
const WS_SALES = '00000000-0000-4000-8001-000000000005'
const WS_OPS = '00000000-0000-4000-8001-000000000006'
const SKILL = '00000000-0000-4000-8002-000000000008'
const KNOWLEDGE = '00000000-0000-4000-8003-000000000005'
const BUDGET = '00000000-0000-4000-8004-000000000004'
const CREDENTIAL = '00000000-0000-4000-8005-000000000003'
const SERVICE = '00000000-0000-4000-8006-000000000003'
const TOOL_3 = '00000000-0000-4000-8007-000000000003'
const TOOL_4 = '00000000-0000-4000-8007-000000000004'
const TOOL_40 = '00000000-0000-4000-8007-000000000040'
const RUN = '00000000-0000-4000-8008-000000000009'
const FILE = '00000000-0000-4000-8009-000000000011'
const uid = (n) => `00000000-0000-4000-800a-${String(n).padStart(12, '0')}`   // a template or its tool

const stubs = {
  RouterLink: { template: '<a><slot/></a>' }, 'router-link': { template: '<a><slot/></a>' },
  ModelPicker: { template: '<div />' },
  AgentEmulator: { template: '<div />' }, Teleport: true,
}
const button = (w, text) => w.findAll('button').find(b => b.text().trim().startsWith(text))

beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockResolvedValue({ data: [] })
  api.patch.mockResolvedValue({ data: {} })
  api.getAgentGuardrails.mockResolvedValue({ data: {} })
  api.getBudgets.mockResolvedValue({ data: [] })
  api.getMemorySettings.mockResolvedValue({ data: {} })
  api.getAgentMemoryDigest.mockResolvedValue({ data: null })
  api.getAgentMemory.mockResolvedValue({ data: { memories: [] } })
  api.getWebSearchModels.mockResolvedValue({ data: { models: [] } })
  api.getAgentWebIntelligence.mockResolvedValue({ data: { config: {}, effective: {}, editable: true } })
  tenancyApi.getAllWorkspaces.mockResolvedValue({ data: [] })
})

describe('AgentIdentityStep — templates', () => {
  const T = (n, extra = {}) => ({
    id: uid(n), name: `T${n}`, template_description: `desc ${n}`, system_prompt_template: `prompt ${n}`,
    prompt_mode: 'replace', agent_rules: [`rule ${n}`], tools: [{ id: uid(n * 10) }], ...extra,
  })
  const blank = () => reactive({ name: '', description: '', tool_ids: [], prompt_mode: 'append' })
  async function mountIdentity(agent, templates) {
    api.listAgentTemplates.mockResolvedValue({ data: templates })
    const w = mount(AgentIdentityStep, { props: { agent, isNew: true }, global: { stubs } })
    await flushPromises()
    return w
  }
  const card = (w, title) => w.findAll('button').find(b => b.text().includes(title))

  it('shows every template behind a toggle, only when there are more than three', async () => {
    const few = await mountIdentity(blank(), [T(1), T(2), T(3)])
    expect(button(few, 'Show all templates')).toBeUndefined()

    const many = await mountIdentity(blank(), [T(1), T(2), T(3), T(4), T(5)])
    expect(card(many, 'T5')).toBeUndefined()
    await button(many, 'Show all templates').trigger('click')
    expect(card(many, 'T5')).toBeDefined()
    await button(many, 'Show fewer').trigger('click')
    expect(card(many, 'T5')).toBeUndefined()
  })

  it('keeps the selected template on screen when the rest are folded away', async () => {
    const w = await mountIdentity(blank(), [T(1), T(2), T(3), T(4), T(5)])
    await button(w, 'Show all templates').trigger('click')
    await card(w, 'T5').trigger('click')
    await button(w, 'Show fewer').trigger('click')
    expect(card(w, 'T5')).toBeDefined()        // the chosen one
    expect(card(w, 'T4')).toBeUndefined()      // the rest are folded
  })

  it('a second template replaces the first, and blank puts everything back', async () => {
    const agent = blank()
    const w = await mountIdentity(agent, [T(1), T(2, { prompt_mode: '', agent_rules: null, tools: null })])

    await card(w, 'T1').trigger('click')
    expect(agent.system_prompt_template).toBe('prompt 1')
    expect(agent.tool_ids).toEqual([uid(10)])

    // T2 sets no mode, rules or tools of its own — T1's must not survive underneath it.
    await card(w, 'T2').trigger('click')
    expect(agent.system_prompt_template).toBe('prompt 2')
    expect(agent.description).toBe('desc 2')
    expect(agent.prompt_mode).toBe('append')
    expect(agent.agent_rules).toBeUndefined()
    expect(agent.tool_ids).toEqual([])

    await card(w, 'Start from blank').trigger('click')
    expect(agent).toEqual({ name: '', description: '', tool_ids: [], prompt_mode: 'append' })
  })

  it('never takes back a purpose the user typed', async () => {
    const agent = blank()
    const w = await mountIdentity(agent, [T(1), T(2)])
    await card(w, 'T1').trigger('click')
    agent.description = 'my own purpose'              // typed over the template's text
    await card(w, 'T2').trigger('click')
    expect(agent.description).toBe('my own purpose')
    await card(w, 'Start from blank').trigger('click')
    expect(agent.description).toBe('my own purpose')
    expect(agent.system_prompt_template).toBeUndefined()
  })
})

describe('AgentIdentityStep — workspace (ADM-1465)', () => {
  const WS = [{ id: WS_SALES, name: 'Sales', org_name: 'Acme' }, { id: WS_OPS, name: 'Ops', org_name: 'Acme' }]
  beforeEach(() => {
    localStorage.setItem('activeWorkspaceId', WS_SALES)
    tenancyApi.getAllWorkspaces.mockResolvedValue({ data: WS })
    api.listAgentTemplates.mockResolvedValue({ data: [] })
  })
  afterEach(() => { localStorage.removeItem('activeWorkspaceId') })
  const options = (w) => w.find('select[aria-label="Selected Workspace"]').findAll('option').map((o) => o.text())

  it('a new agent belongs to the active workspace, and the field offers only it', async () => {
    const agent = reactive({ name: '', tool_ids: [] })
    const w = mount(AgentIdentityStep, { props: { agent, isNew: true }, global: { stubs } })
    await flushPromises()
    expect(agent.workspace).toBe(WS_SALES)
    expect(options(w)).toEqual(['Acme · Sales'])
    expect(w.find('select[aria-label="Selected Workspace"]').attributes('disabled')).toBeDefined()
    expect(w.text()).toContain('A new agent belongs to the workspace you are working in.')
  })

  it('an active workspace kept as an old number (before ADM-1452) is not taken for a new agent', async () => {
    localStorage.setItem('activeWorkspaceId', '5')
    const agent = reactive({ name: '', tool_ids: [] })
    mount(AgentIdentityStep, { props: { agent, isNew: true }, global: { stubs } })
    await flushPromises()
    expect(agent.workspace ?? null).toBe(null)
  })

  it('an existing agent shows its own workspace as a label and is never offered another (ADM-1418)', async () => {
    // The server refuses a save that names any workspace but the active one (AgentProfileSerializer), so the field
    // only shows the agent's own workspace, disabled: no workspace picker outside the switcher.
    const agent = reactive({ id: AGENT_3, name: 'A', workspace: WS_OPS, tool_ids: [] })
    const w = mount(AgentIdentityStep, { props: { agent, isNew: false }, global: { stubs } })
    await flushPromises()
    expect(agent.workspace).toBe(WS_OPS)
    expect(options(w)).toEqual(['Acme · Ops'])
    expect(options(w)).not.toContain('Acme · Sales')
    expect(w.find('select[aria-label="Selected Workspace"]').attributes('disabled')).toBeDefined()
  })
})

describe('rendering a step does not edit the draft', () => {
  it('DefineBrainStep leaves a missing agent_policy missing', async () => {
    const agent = reactive({ id: AGENT })
    mount(DefineBrainStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    expect('agent_policy' in agent).toBe(false)
  })

  it('AutonomySafetyStep leaves a missing agent_policy missing, and writes one on a real change', async () => {
    const agent = reactive({ id: AGENT })
    const w = mount(AutonomySafetyStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    expect('agent_policy' in agent).toBe(false)

    await w.find('select').setValue('low')               // "Require approval for actions above"
    expect(agent.agent_policy).toEqual({ risk_ceiling: 'low' })
  })
})

describe('AutonomySafetyStep', () => {
  it('offers Code Execution to an agent, off until turned on, and not to the Coding Agent or the Super Agent (ADM-1188, ADM-1530)', async () => {
    const agent = reactive({ id: AGENT, name: 'A' })
    const normal = mount(AutonomySafetyStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    expect(normal.text()).toContain('Code Execution')
    const toggle = normal.findAll('[role="switch"]').find((s) => s.element.closest('.capability-card')?.textContent.includes('Code Execution'))
    expect(toggle.attributes('aria-checked')).toBe('false')
    await toggle.trigger('click')
    expect(agent.code_mode_enabled).toBe(true)
    const coding = mount(AutonomySafetyStep, {
      props: { agent: reactive({ id: AGENT_2, name: 'Coding Agent', is_builtin_agent: true, builtin_key: 'lets-code' }) },
      global: { stubs },
    })
    await flushPromises()
    expect(coding.text()).not.toContain('Code Execution')
    const superAgent = mount(AutonomySafetyStep, {
      props: { agent: reactive({ id: AGENT_2, name: 'Super Agent', is_platform_super_agent: true }) },
      global: { stubs },
    })
    await flushPromises()
    expect(superAgent.text()).not.toContain('Code Execution')
  })

  it('shows the Workflows switch at the agent\'s default until chosen, and stores the choice (ADM-1358)', async () => {
    const normal = reactive({ id: AGENT, name: 'A', workflows_enabled: null, workflows_default: false })
    const w = mount(AutonomySafetyStep, { props: { agent: normal }, global: { stubs } })
    await flushPromises()
    const sw = w.find('#workflows-switch')
    expect(sw.attributes('aria-checked')).toBe('false')
    expect(w.text()).toContain('The agent has no workflow tools')
    await sw.trigger('click')
    expect(normal.workflows_enabled).toBe(true)
    expect(w.find('#workflows-switch').attributes('aria-checked')).toBe('true')

    const superAgent = reactive({ id: AGENT_2, name: 'Super Agent', workflows_enabled: null, workflows_default: true })
    const s = mount(AutonomySafetyStep, { props: { agent: superAgent }, global: { stubs } })
    await flushPromises()
    expect(s.find('#workflows-switch').attributes('aria-checked')).toBe('true')
    await s.find('#workflows-switch').trigger('click')
    expect(superAgent.workflows_enabled).toBe(false)
  })

  it('shows Video Studio and Training Data off until chosen, and locked on for their built-in agents (ADM-1358)', async () => {
    const agent = reactive({ id: AGENT, name: 'A', video_studio_enabled: false, training_data_enabled: false,
      switch_locks: { video_studio: false, training_data: false } })
    const w = mount(AutonomySafetyStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    for (const [id, field] of [['#video-studio-switch', 'video_studio_enabled'], ['#training-data-switch', 'training_data_enabled']]) {
      expect(w.find(id).attributes('aria-checked')).toBe('false')
      await w.find(id).trigger('click')
      expect(agent[field]).toBe(true)
      expect(w.find(id).attributes('aria-checked')).toBe('true')
    }
    expect(w.text()).toContain('The agent has every Video Studio tool')
    expect(w.text()).toContain('The agent has every Training Data tool')

    const assistant = reactive({ id: AGENT_2, name: 'Training Assistant', training_data_enabled: false,
      switch_locks: { video_studio: false, training_data: true } })
    const t = mount(AutonomySafetyStep, { props: { agent: assistant }, global: { stubs } })
    await flushPromises()
    const locked = t.find('#training-data-switch')
    expect(locked.attributes('aria-checked')).toBe('true')
    expect(locked.attributes('disabled')).toBeDefined()
    expect(t.text()).toContain('Always on for the Training Assistant.')
    expect(t.find('#video-studio-switch').attributes('aria-checked')).toBe('false')
  })

  it('offers only Manual and Autonomous, and shows a stored plan-review mode as its mapped mode (ADM-1306)', async () => {
    const agent = reactive({ id: AGENT, name: 'A', agent_run_mode: 'plan_review_autonomous' })
    const w = mount(AutonomySafetyStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    const cards = w.findAll('.mode-card')
    expect(cards.map((c) => c.find('.block').text())).toEqual(['Manual', 'Autonomous'])
    expect(w.text()).not.toContain('Plan review')
    expect(cards[1].attributes('aria-pressed')).toBe('true')
    expect(w.text()).toContain('choose Plan in the chat box')
    await cards[0].trigger('click')
    expect(agent.agent_run_mode).toBe('manual')
  })

  it('confirms a saved spending limit (notify was used without being imported)', async () => {
    api.createBudget.mockResolvedValue({ data: { id: BUDGET } })
    const w = mount(AutonomySafetyStep, { props: { agent: reactive({ id: AGENT, name: 'A' }) }, global: { stubs } })
    await flushPromises()
    await button(w, 'Save limit').trigger('click')
    await flushPromises()
    expect(api.createBudget).toHaveBeenCalledTimes(1)
    expect(notify.success).toHaveBeenCalledWith('Spending limit saved')

    api.createBudget.mockRejectedValue({ response: { status: 403 } })
    await button(w, 'Save limit').trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('You need budget-manage permission for this organization')
  })

  it('points its links at real destinations', async () => {
    const w = mount(AutonomySafetyStep, { props: { agent: reactive({ id: AGENT, tool_ids: [] }) }, global: { stubs } })
    await flushPromises()
    await button(w, 'View Autonomy Guide').trigger('click')
    expect(router.push).toHaveBeenLastCalledWith({ path: '/dashboard/help-center/docs', query: { area: 'Agents' } })
    // The Knowledge & Tools step is asked of the editor, not pushed as a URL (a push to the address the
    // editor is already on does nothing).
    await button(w, 'Knowledge & Tools').trigger('click')
    expect(w.emitted('open-step')).toEqual([['tools']])
  })
})

describe('steps that need a saved agent say so', () => {
  it('CredentialsStep — Attach on an unsaved agent warns instead of doing nothing', async () => {
    credentialsApi.listGlobal.mockResolvedValue({ data: { credentials: [{ id: CREDENTIAL, is_global: true, credential_name: 'Key' }] } })
    const w = mount(CredentialsStep, { props: { agent: reactive({}) }, global: { stubs } })
    await flushPromises()
    await button(w, 'Attach').trigger('click')
    expect(credentialsApi.assign).not.toHaveBeenCalled()
    expect(notify.info).toHaveBeenCalledWith('Save your agent first, then attach credentials.')
  })

  it('SkillsStep — "Create & assign" without an agent reports a created, unassigned skill', async () => {
    api.get.mockResolvedValue({ data: { results: [], next: null } })
    api.post.mockResolvedValue({ data: { id: SKILL, name: 'Playbook' } })
    const w = mount(SkillsStep, { props: { agent: reactive({}) }, global: { stubs } })
    await flushPromises()
    await button(w, 'New skill').trigger('click')
    await w.find('input[placeholder^="Skill name"]').setValue('Playbook')
    await button(w, 'Create & assign').trigger('click')
    await flushPromises()
    expect(api.patch).not.toHaveBeenCalled()
    expect(notify.success).toHaveBeenCalledTimes(1)
    expect(notify.success.mock.calls[0][0]).toBe('Created Playbook. Save your agent first, then assign it here.')
  })
})

describe('SkillsStep', () => {
  it('loads every page of skills, not only the first', async () => {
    const pageOf = (from, n) => Array.from({ length: n }, (_, i) => ({ id: from + i, name: `s${from + i}` }))
    api.get.mockImplementation((url, opts) => Promise.resolve({
      data: opts.params.page === 1 ? { results: pageOf(1, 100), next: 'x' } : { results: pageOf(101, 5), next: null },
    }))
    const w = mount(SkillsStep, { props: { agent: reactive({ id: AGENT, skills: [] }) }, global: { stubs } })
    await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(api.get).toHaveBeenNthCalledWith(1, '/skills/', { params: { page: 1, page_size: 100 } })
    expect(api.get).toHaveBeenNthCalledWith(2, '/skills/', { params: { page: 2, page_size: 100 } })
    expect(w.text()).toContain('Page 1 of 18')            // 105 skills, 6 a page
  })

  it('tells the editor what it saved', async () => {
    api.get.mockResolvedValue({ data: { results: [{ id: SKILL, name: 'Playbook', slug: 'p', description: 'd' }], next: null } })
    const agent = reactive({ id: AGENT, skills: [], skill_ids: [] })
    const w = mount(SkillsStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    await button(w, 'Assign').trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith(`/agents/${AGENT}/`, { skill_ids: [SKILL] })
    expect(w.emitted('saved')).toEqual([[{ skill_ids: [SKILL], skills: [{ id: SKILL, name: 'Playbook', slug: 'p', description: 'd' }] }]])
  })
})

describe('KnowledgeToolsStep — attaching knowledge', () => {
  const kbStubs = { ...stubs, WebIntelligenceCard: true, ToolIcon: true, AddWebsiteSourceModal: true, WebSourcePagesModal: true, IntegrationHubModal: true }
  beforeEach(() => {
    api.listWebSources = vi.fn().mockResolvedValue({ data: [] })
    api.getLlmUsage = vi.fn().mockResolvedValue({ data: {} })
    api.getAgentKnowledgeAttachments = vi.fn().mockResolvedValue({ data: { attached: [] } })
    api.listKnowledgeSources = vi.fn().mockResolvedValue({ data: { sources: [] } })
    api.listKnowledge = vi.fn().mockResolvedValue({ data: { resources: [{ id: KNOWLEDGE, name: 'Handbook', kind: 'file', chunk_count: 3 }] } })
    api.getConnectors = vi.fn().mockResolvedValue({ data: { connectors: [] } })
    // The step opens a live-indexing socket for a saved agent; nothing here needs it to connect.
    vi.stubGlobal('WebSocket', class { static OPEN = 1; close() {} })
  })

  it('warns on an unsaved agent instead of PATCHing /agents/undefined/', async () => {
    const w = mount(KnowledgeToolsStep, { props: { agent: reactive({}) }, global: { stubs: kbStubs } })
    await flushPromises()
    await button(w, 'Attach').trigger('click')
    await flushPromises()
    expect(api.patch).not.toHaveBeenCalled()
    expect(notify.info).toHaveBeenCalledWith('Save your agent first, then attach knowledge.')
  })

  it('tells the editor what it saved', async () => {
    const agent = reactive({ id: AGENT, knowledge_sources: [], knowledge_source_ids: [] })
    const w = mount(KnowledgeToolsStep, { props: { agent }, global: { stubs: kbStubs } })
    await flushPromises()
    await button(w, 'Attach').trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith(`/agents/${AGENT}/`, { knowledge_source_ids: [KNOWLEDGE] })
    expect(w.emitted('saved')).toEqual([[{ knowledge_source_ids: [KNOWLEDGE] }]])
  })
})

describe('KnowledgeToolsStep — connectors on a shared agent (2026-12-01)', () => {
  // The Platform Super Agent's row held three of one person's Kurumera tools: its editor offered that person's
  // connectors to Assign onto the row everyone shares.
  const kbStubs = { ...stubs, WebIntelligenceCard: true, ToolIcon: true, AddWebsiteSourceModal: true, WebSourcePagesModal: true, IntegrationHubModal: true }
  const connected = [{ kind: 'service', id: SERVICE, name: 'GitHub', connected: true, tools: [{ id: TOOL_40, name: 'GITHUB_LIST' }] }]
  beforeEach(() => {
    api.listWebSources = vi.fn().mockResolvedValue({ data: [] })
    api.getLlmUsage = vi.fn().mockResolvedValue({ data: {} })
    api.getAgentKnowledgeAttachments = vi.fn().mockResolvedValue({ data: { attached: [] } })
    api.listKnowledgeSources = vi.fn().mockResolvedValue({ data: { sources: [] } })
    api.listKnowledge = vi.fn().mockResolvedValue({ data: { resources: [] } })
    api.getConnectors = vi.fn().mockResolvedValue({ data: { connectors: connected } })
    vi.stubGlobal('WebSocket', class { static OPEN = 1; close() {} })
  })
  const assignButtons = (w) => w.findAll('button').filter((b) => b.text() === 'Assign')

  it('the Super Agent says each person brings their own, and offers nothing to assign', async () => {
    const w = mount(KnowledgeToolsStep, { props: { agent: reactive({ id: AGENT_3052, is_platform_super_agent: true, is_builtin_agent: true, includes_person_connectors: true }) }, global: { stubs: kbStubs } })
    await flushPromises()
    expect(w.find('[data-test="shared-agent-connectors"]').text()).toContain('own connectors come with this agent')
    expect(assignButtons(w)).toHaveLength(0)
  })

  it('another shared agent says connectors are not assigned to it; a person’s own agent still assigns', async () => {
    let w = mount(KnowledgeToolsStep, { props: { agent: reactive({ id: AGENT_7, is_builtin_agent: true }) }, global: { stubs: kbStubs } })
    await flushPromises()
    expect(w.find('[data-test="shared-agent-connectors"]').text()).toContain('shared by everyone')
    expect(assignButtons(w)).toHaveLength(0)
    w.unmount()
    w = mount(KnowledgeToolsStep, { props: { agent: reactive({ id: AGENT_8, tool_ids: [] }) }, global: { stubs: kbStubs } })
    await flushPromises()
    expect(w.find('[data-test="shared-agent-connectors"]').exists()).toBe(false)
    expect(assignButtons(w).length).toBeGreaterThan(0)
  })
})

describe('SubAgentsStep', () => {
  it('tells the editor what it saved', async () => {
    api.getAgents = vi.fn().mockResolvedValue({ data: [{ id: AGENT, name: 'me' }, { id: AGENT_9, name: 'Helper', is_paused: false }] })
    const agent = reactive({ id: AGENT, sub_agents: [], sub_agent_ids: [] })
    const w = mount(SubAgentsStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    await button(w, 'Add to team').trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith(`/agents/${AGENT}/`, { sub_agent_ids: [AGENT_9] })
    expect(w.emitted('saved')).toEqual([[{ sub_agent_ids: [AGENT_9], sub_agents: [{ id: AGENT_9, name: 'Helper', is_paused: false }] }]])
  })
})

describe('ScopeAssistantStep', () => {
  it('does not send set_as_assistant once Enabled is unticked', async () => {
    const agent = reactive({ id: AGENT, is_builtin_agent: true, builtin_visibility: 'admin', builtin_key: 'helper', builtin_enabled: true })
    const w = mount(ScopeAssistantStep, { props: { agent }, global: { stubs } })
    const [enabled, assistant] = w.findAll('input[type="checkbox"]')
    await assistant.setValue(true)
    await enabled.setValue(false)
    await nextTick()
    expect(assistant.element.checked).toBe(false)         // reset, not merely disabled
    await button(w, 'Convert & apply').trigger('click')
    await flushPromises()
    expect(api.patch.mock.calls[0][1]).toMatchObject({ builtin_enabled: false, set_as_assistant: false })

    // Enabled again → the box is free but stays unticked until the user ticks it.
    await enabled.setValue(true)
    await assistant.setValue(true)
    await button(w, 'Convert & apply').trigger('click')
    await flushPromises()
    expect(api.patch.mock.calls[1][1]).toMatchObject({ builtin_enabled: true, set_as_assistant: true })
  })
})

describe('TestPublishMonitorStep', () => {
  async function mountFinal({ publishedAt = null, saveFirst, agent = { id: AGENT, publish_status: 'draft' } } = {}) {
    api.getAgentMonitoring.mockResolvedValue({ data: { publish: { published_at: publishedAt } } })
    api.publishAgent.mockResolvedValue({ data: { id: AGENT, publish_status: 'published' } })
    api.rollbackAgent.mockResolvedValue({ data: { id: AGENT } })
    const w = mount(TestPublishMonitorStep, { props: { agent: reactive(agent), saveFirst }, global: { stubs } })
    await flushPromises()
    return w
  }

  it('saves pending edits before publishing, and does not publish when the save failed', async () => {
    const saveFirst = vi.fn().mockResolvedValue(false)
    const w = await mountFinal({ saveFirst })
    await button(w, 'Publish Configuration').trigger('click')
    await flushPromises()
    expect(saveFirst).toHaveBeenCalledTimes(1)
    expect(api.publishAgent).not.toHaveBeenCalled()

    saveFirst.mockResolvedValue(true)
    await button(w, 'Publish Configuration').trigger('click')
    await flushPromises()
    expect(api.publishAgent).toHaveBeenCalledWith(AGENT)
    expect(w.emitted('published')).toHaveLength(1)
  })

  it('offers no rollback before the first publish', async () => {
    const w = await mountFinal({ publishedAt: null })
    const rb = button(w, 'Rollback')
    expect(rb.attributes('disabled')).toBeDefined()
    await rb.trigger('click')
    expect(confirm).not.toHaveBeenCalled()
    expect(api.rollbackAgent).not.toHaveBeenCalled()
  })

  it('asks before rolling back', async () => {
    const w = await mountFinal({ publishedAt: '2026-10-01T00:00:00Z', agent: { id: AGENT, publish_status: 'published' } })
    confirm.mockResolvedValueOnce(false)
    await button(w, 'Rollback').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(confirm.mock.calls[0][0]).toMatchObject({ confirmText: 'Roll back', danger: true })
    expect(api.rollbackAgent).not.toHaveBeenCalled()

    confirm.mockResolvedValueOnce(true)
    await button(w, 'Rollback').trigger('click')
    await flushPromises()
    expect(api.rollbackAgent).toHaveBeenCalledWith(AGENT)
  })
})

describe('WebIntelligenceCard', () => {
  it('a failed "Test this model" keeps the unsaved form and refreshes only the model list', async () => {
    const model = (available) => ({
      provider: 'openai', provider_label: 'OpenAI', model_id: 'gpt-5.1', display_name: 'gpt-5.1',
      search_mode: 'native', search_mode_label: 'Native', mechanism: 'm', available,
    })
    // The live test is a platform administrator's (it runs a paid search on a platform key): the API says so.
    api.getAgentWebIntelligence.mockResolvedValue({ data: {
      editable: true, config: {}, can_choose_engine: true,
      effective: { enabled: true, search_model: { provider: 'openai', model_id: 'gpt-5.1' } },
    } })
    api.getWebSearchModels.mockResolvedValueOnce({ data: { models: [model(true)] } })
      .mockResolvedValueOnce({ data: { models: [model(false)] } })
    api.probeWebSearchModel.mockResolvedValue({ data: { status: 'failed', detail: 'no key' } })

    const w = mount(WebIntelligenceCard, { props: { agent: reactive({ id: AGENT }) }, global: { stubs } })
    await flushPromises()
    const maxResults = w.find('input[type="number"]')
    await maxResults.setValue(7)                          // an edit the user has not saved
    expect(w.text()).toContain('Unsaved changes')

    await button(w, 'Test this model').trigger('click')
    await flushPromises()

    expect(api.getAgentWebIntelligence).toHaveBeenCalledTimes(1)   // the form was NOT reloaded
    expect(api.getWebSearchModels).toHaveBeenCalledTimes(2)        // only the list was
    expect(maxResults.element.value).toBe('7')
    expect(w.text()).toContain('Unsaved changes')
    expect(w.text()).toContain('Failed — no key')
    expect(w.text()).toContain('(not available)')                  // the model's new availability shows
  })

  it('a person sees no search engine, no live test and no provider in the model list', async () => {
    api.getAgentWebIntelligence.mockResolvedValue({ data: {
      editable: true, config: {}, can_choose_engine: false,
      effective: { enabled: true, search_model: { provider: 'route-abc123', model_id: 'gpt-5.1' } },
    } })
    api.getWebSearchModels.mockResolvedValueOnce({ data: { models: [
      { provider: 'route-abc123', model_id: 'gpt-5.1', display_name: 'gpt-5.1', search_mode: 'native',
        search_mode_label: 'Native', available: true },
    ] } })
    const w = mount(WebIntelligenceCard, { props: { agent: reactive({ id: AGENT }) }, global: { stubs } })
    await flushPromises()
    expect(w.text()).not.toContain('Preferred search engine')
    expect(w.text()).not.toContain('Test this model')
    expect(w.findAll('optgroup')).toHaveLength(0)
    expect(w.text()).not.toMatch(/openai|openrouter|serper|tavily/i)
  })

  it('sends a model id that itself contains "::" whole', async () => {
    api.getAgentWebIntelligence.mockResolvedValue({ data: {
      editable: true, config: {},
      effective: { enabled: true, search_model: { provider: 'openrouter', model_id: 'vendor::model::v2' } },
    } })
    api.getWebSearchModels.mockResolvedValue({ data: { models: [{
      provider: 'openrouter', provider_label: 'OpenRouter', model_id: 'vendor::model::v2', display_name: 'x',
      search_mode: 'native', search_mode_label: 'Native', mechanism: 'm', available: true,
    }] } })
    api.updateAgentWebIntelligence.mockResolvedValue({ data: { config: {} } })
    const w = mount(WebIntelligenceCard, { props: { agent: reactive({ id: AGENT }) }, global: { stubs } })
    await flushPromises()
    await w.find('input[type="number"]').setValue(7)
    await button(w, 'Save web settings').trigger('click')
    await flushPromises()
    expect(api.updateAgentWebIntelligence.mock.calls[0][1].search_model)
      .toEqual({ provider: 'openrouter', model_id: 'vendor::model::v2' })
  })

  it('offers no search mode, fallback switch or per-turn search counts (ADM-1112)', async () => {
    api.getAgentWebIntelligence.mockResolvedValue({ data: { editable: true, config: {}, effective: { enabled: true } } })
    api.getWebSearchModels.mockResolvedValue({ data: { models: [] } })
    api.updateAgentWebIntelligence.mockResolvedValue({ data: { config: {} } })
    const w = mount(WebIntelligenceCard, { props: { agent: reactive({ id: AGENT }) }, global: { stubs } })
    await flushPromises()
    for (const gone of ['Search mode', 'Search engine fallback', 'Searches per turn', 'Model searches per turn']) {
      expect(w.text()).not.toContain(gone)
    }
    await w.find('input[type="number"]').setValue(7)
    await button(w, 'Save web settings').trigger('click')
    await flushPromises()
    const sent = api.updateAgentWebIntelligence.mock.calls[0][1]
    for (const gone of ['mode', 'allow_engine_fallback', 'max_search_calls_per_turn', 'max_native_search_calls_per_turn']) {
      expect(sent).not.toHaveProperty(gone)
    }
  })
})

// The editor is mounted in the user dashboard AND in the admin dashboard. Its steps ask the editor which
// (composables/editorShell.js) instead of sending every link to /dashboard.
describe('editor steps in the admin shell', () => {
  // A stand-in for AgentEditor: provides the shell exactly as it does, then renders the step.
  function inAdminShell(Step, props) {
    const Host = {
      components: { Step },
      setup() {
        provideEditorShell({ isAdmin: computed(() => true), href: (to) => `/resolved${typeof to === 'string' ? to : to.path}` })
        return { props }
      },
      template: '<Step v-bind="props" />',
    }
    return mount(Host, { global: { stubs } })
  }

  it("keeps an agent's own pages inside the admin shell", async () => {
    const w = inAdminShell(AutonomySafetyStep, { agent: reactive({ id: AGENT_4, tool_ids: [] }) })
    await flushPromises()
    await button(w, 'Manage guardrails').trigger('click')
    expect(router.push).toHaveBeenLastCalledWith(`/admin-dashboard/agents/${AGENT_4}/guardrails`)
    await button(w, 'Test these settings').trigger('click')
    expect(router.push).toHaveBeenLastCalledWith(`/admin-dashboard/agents/${AGENT_4}/monitor`)
  })

  it('opens a user-dashboard page in a new tab instead of leaving the editor', async () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    const w = inAdminShell(AutonomySafetyStep, { agent: reactive({ id: AGENT_4, tool_ids: [] }) })
    await flushPromises()
    await button(w, 'Budgets').trigger('click')
    expect(open).toHaveBeenCalledWith('/resolved/dashboard/budgets', '_blank', 'noopener')
    expect(router.push).not.toHaveBeenCalled()
  })

  it('sends the built-in library link to the admin console', async () => {
    api.listAgentTemplates.mockResolvedValue({ data: [] })
    const w = inAdminShell(AgentIdentityStep, { agent: reactive({ name: '' }), isNew: true })
    await flushPromises()
    await button(w, 'View all built-in agents to clone').trigger('click')
    expect(router.push).toHaveBeenLastCalledWith({ name: 'admin-builtin-agents' })
  })

  it('a step with no editor above it still links into the user dashboard', async () => {
    const w = mount(AutonomySafetyStep, { props: { agent: reactive({ id: AGENT_4, tool_ids: [] }) }, global: { stubs } })
    await flushPromises()
    await button(w, 'Manage guardrails').trigger('click')
    expect(router.push).toHaveBeenLastCalledWith(`/dashboard/agents/${AGENT_4}/guardrails`)
    await button(w, 'Budgets').trigger('click')
    expect(router.push).toHaveBeenLastCalledWith('/dashboard/budgets')
  })
})

describe('TestPublishMonitorStep — only real activity (F-M9/F-H10)', () => {
  async function mountWith(monitoring) {
    if (monitoring instanceof Error) api.getAgentMonitoring.mockRejectedValue(monitoring)
    else api.getAgentMonitoring.mockResolvedValue({ data: monitoring })
    const w = mount(TestPublishMonitorStep, { props: { agent: reactive({ id: AGENT, publish_status: 'draft' }) }, global: { stubs } })
    await flushPromises()
    return w
  }

  it('an agent with no runs shows no invented figures or demo runs', async () => {
    const w = await mountWith({
      publish: { status: 'draft', published_at: null },
      kpis: { success_rate: 100, avg_response_ms: null, runs_24h: 0, cost_24h: 0 },
      health: { status: 'idle', error_rate: 0, avg_latency_ms: null },
      activity_timeseries: Array.from({ length: 24 }, () => ({ count: 0 })),
      recent_runs: [],
    })
    const text = w.text()
    for (const fake of ['1,842', '4.8 / 5', '+18.4%', '1,248', 'Lead qualification', 'All assertions passed', '1.42s', 'All systems normal']) {
      expect(text).not.toContain(fake)
    }
    expect(text).toContain('No runs yet')
    expect(text).toContain('No activity in the last 24 hours')
    expect(w.find('path[fill="url(#activityFill)"]').exists()).toBe(false)   // no chart drawn from nothing
  })

  it('shows the real runs and numbers it was given', async () => {
    const w = await mountWith({
      publish: { status: 'published', published_at: '2026-10-01T00:00:00Z' },
      kpis: { success_rate: 75, avg_response_ms: 2500, runs_24h: 4, cost_24h: 0.12 },
      health: { status: 'degraded', error_rate: 25, avg_latency_ms: 2500 },
      activity_timeseries: [{ count: 1 }, { count: 3 }],
      recent_runs: [{ id: RUN, status: 'error', request_source: 'chat', model: 'gpt-x', latency_ms: 2000, cost_estimate: 0.03, created_at: new Date().toISOString() }],
    })
    const text = w.text()
    expect(text).toContain('75%')
    expect(text).toContain('2.50s')
    expect(text).toContain('gpt-x')
    expect(text).toContain('Error')
    expect(text).toContain('25% errors')
  })

  it('a failed load says so, with Retry — not zeros or demo data', async () => {
    const w = await mountWith(Object.assign(new Error('boom'), { response: { status: 500 } }))
    expect(w.text()).toContain("Couldn't load this agent's activity")
    expect(w.text()).not.toContain('1,842')
    api.getAgentMonitoring.mockResolvedValue({ data: { kpis: { runs_24h: 2, success_rate: 100 }, health: { status: 'healthy' }, recent_runs: [], activity_timeseries: [] } })
    await button(w, 'Retry').trigger('click')
    await flushPromises()
    expect(api.getAgentMonitoring).toHaveBeenCalledTimes(2)
    expect(w.text()).not.toContain("Couldn't load this agent's activity")
  })

  it('Publish runs once while a publish is in flight', async () => {
    const w = await mountWith({ publish: {} })
    let release
    api.publishAgent.mockImplementation(() => new Promise((r) => { release = r }))
    await button(w, 'Publish Configuration').trigger('click')
    await button(w, 'Updating').trigger('click')
    expect(api.publishAgent).toHaveBeenCalledTimes(1)
    release({ data: { id: AGENT } })
    await flushPromises()
  })
})

describe('AutonomySafetyStep — tool names come from the agent record (Phase 5 item 5)', () => {
  it('does not download the tool catalog when the record names every selected tool', async () => {
    const agent = reactive({ id: AGENT, tool_ids: [TOOL_3], tools: [{ id: TOOL_3, name: 'SEND_EMAIL', display_name: 'Send email' }] })
    const w = mount(AutonomySafetyStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    expect(api.get.mock.calls.filter(c => String(c[0]).startsWith('/tools/definitions'))).toHaveLength(0)
    expect(w.text()).toContain('Send email')
  })

  it('falls back to the catalog once for a picked tool the record does not carry yet', async () => {
    api.get.mockImplementation((url) => Promise.resolve({ data: String(url).startsWith('/tools/definitions')
      ? { results: [{ id: TOOL_4, name: 'WEB_SEARCH', display_name: 'Web search' }], next: null } : [] }))
    const agent = reactive({ id: AGENT, tool_ids: [TOOL_4], tools: [] })
    const w = mount(AutonomySafetyStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    agent.tool_ids = [TOOL_4]                                  // a change must not fetch it again
    await flushPromises()
    expect(api.get.mock.calls.filter(c => String(c[0]).startsWith('/tools/definitions'))).toHaveLength(1)
    expect(w.text()).toContain('Web search')
  })
})

describe('KnowledgeToolsStep — file status poller (Phase 5 item 1)', () => {
  const kbStubs = { ...stubs, WebIntelligenceCard: true, ToolIcon: true, AddWebsiteSourceModal: true, WebSourcePagesModal: true, IntegrationHubModal: true }
  beforeEach(() => {
    api.listWebSources = vi.fn().mockResolvedValue({ data: [] })
    api.getLlmUsage = vi.fn().mockResolvedValue({ data: {} })
    api.getAgentKnowledgeAttachments = vi.fn().mockResolvedValue({ data: { attached: [] } })
    api.listKnowledgeSources = vi.fn().mockResolvedValue({ data: { sources: [] } })
    api.listKnowledge = vi.fn().mockResolvedValue({ data: { resources: [] } })
    api.getConnectors = vi.fn().mockResolvedValue({ data: { connectors: [] } })
    api.getAgentFileStatus = vi.fn().mockResolvedValue({ data: { index_status: 'embedding' } })
    vi.stubGlobal('WebSocket', class { static OPEN = 1; close() {} })
  })
  afterEach(() => { vi.useRealTimers() })

  it('polls an indexing file until it is ready, and stops when the step unmounts', async () => {
    vi.useFakeTimers()
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/context_files/' ? [{ id: FILE, filename: 'a.pdf', index_status: 'embedding' }] : [] }))
    const w = mount(KnowledgeToolsStep, { props: { agent: reactive({ id: AGENT }) }, global: { stubs: kbStubs } })
    await vi.advanceTimersByTimeAsync(0)
    expect(api.getAgentFileStatus).not.toHaveBeenCalled()       // the first check waits one interval
    await vi.advanceTimersByTimeAsync(2000)
    expect(api.getAgentFileStatus).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(api.getAgentFileStatus).toHaveBeenCalledTimes(2)
    w.unmount()
    await vi.advanceTimersByTimeAsync(20000)
    expect(api.getAgentFileStatus).toHaveBeenCalledTimes(2)
  })

  it('stops on a final status', async () => {
    vi.useFakeTimers()
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/context_files/' ? [{ id: FILE, filename: 'a.pdf', index_status: 'embedding' }] : [] }))
    api.getAgentFileStatus.mockResolvedValue({ data: { index_status: 'ready', chunk_count: 4 } })
    mount(KnowledgeToolsStep, { props: { agent: reactive({ id: AGENT }) }, global: { stubs: kbStubs } })
    await vi.advanceTimersByTimeAsync(2000)
    await vi.advanceTimersByTimeAsync(20000)
    expect(api.getAgentFileStatus).toHaveBeenCalledTimes(1)
  })
})

describe('KnowledgeToolsStep — live indexing socket (Phase 3)', () => {
  const kbStubs = { ...stubs, WebIntelligenceCard: true, ToolIcon: true, AddWebsiteSourceModal: true, WebSourcePagesModal: true, IntegrationHubModal: true }
  let sockets
  beforeEach(() => {
    api.listWebSources = vi.fn().mockResolvedValue({ data: [] })
    api.getLlmUsage = vi.fn().mockResolvedValue({ data: {} })
    api.getAgentKnowledgeAttachments = vi.fn().mockResolvedValue({ data: { attached: [] } })
    api.listKnowledgeSources = vi.fn().mockResolvedValue({ data: { sources: [] } })
    api.listKnowledge = vi.fn().mockResolvedValue({ data: { resources: [] } })
    api.getConnectors = vi.fn().mockResolvedValue({ data: { connectors: [] } })
    sockets = []
    vi.stubGlobal('WebSocket', class {
      static OPEN = 1
      constructor(url) { this.url = url; this.readyState = 0; sockets.push(this) }
      close() { this.readyState = 3 }
    })
  })
  afterEach(() => { vi.useRealTimers() })

  it('reconnects after a drop, and not after the step unmounts', async () => {
    vi.useFakeTimers()
    const w = mount(KnowledgeToolsStep, { props: { agent: reactive({ id: AGENT_7 }) }, global: { stubs: kbStubs } })
    await vi.advanceTimersByTimeAsync(0)
    expect(sockets).toHaveLength(1)
    expect(sockets[0].url).toContain(`/ws/knowledge-index/${AGENT_7}/`)
    sockets[0].readyState = 1; sockets[0].onopen()
    sockets[0].readyState = 3; sockets[0].onclose({ code: 1006 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(sockets).toHaveLength(2)
    w.unmount()
    sockets[1].onclose?.({ code: 1006 })
    await vi.advanceTimersByTimeAsync(60000)
    expect(sockets).toHaveLength(2)
  })
})
