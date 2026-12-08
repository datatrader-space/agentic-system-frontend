// @vitest-environment jsdom
// ADM-1465: a Run agent step's agent is chosen or made on the step (as Make's "Run an agent" and Zapier's "Run Agent")
// and edited only in the agent editor. The list names each agent's model and tools, an agent with no model says so
// first, "New agent" makes one and chooses it, and the chosen agent shows "Open in agent editor" and "Used by N".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import AgentRunSettings from './AgentRunSettings.vue'
import { editorHarness, HARNESS_WORKFLOW_ID } from '../wfNodeModal.testHarness'

// Every id is a UUID, as the API names it (ADM-1452); the old number is the last digits.
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const HELPER = uuid(7)
const BARE = uuid(8)
const SOLO = uuid(9)
const GONE_AGENT = uuid(99)
const MAILER = uuid(21)
const RESEARCHER = uuid(22)
const GPT_FAST = uuid(55)
const SEND_EMAIL = uuid(101)
const WEB_SEARCH = uuid(102)
const GENERATE_VIDEO = uuid(103)

const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  getLlmModels: vi.fn(),
  getWorkflowAgentUsage: vi.fn(),
  listProjects: vi.fn(async () => ({ data: { projects: [] } })),     // the Code workspace field (ADM-1466)
}))
vi.mock('@/services/api', () => ({ default: api }))

// The real model picker is tested on its own (ModelPicker.test.js): here one button picks the model GPT_FAST.
const ModelPickerStub = defineComponent({
  props: { modelValue: { type: [Number, String], default: null } },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () => h('button', { type: 'button', class: 'model-stub', onClick: () => emit('update:modelValue', GPT_FAST) },
      props.modelValue ? `Model ${props.modelValue}` : 'Choose a model…')
  },
})

const AGENTS = [
  { id: HELPER, name: 'Helper', default_model: uuid(3), default_model_name: 'GPT Fast', tools_count: 2 },
  { id: BARE, name: 'Bare', default_model: null, default_model_name: null, tools_count: 0 },
  { id: SOLO, name: 'Solo', default_model: uuid(4), default_model_name: 'Claude Small', tools_count: 1 },
]

const TOOLS = [
  { id: SEND_EMAIL, name: 'SEND_EMAIL', display_name: 'Send email', description: 'Sends an email.' },
  { id: WEB_SEARCH, name: 'WEB_SEARCH', display_name: 'Web search', description: 'Searches the web.' },
  { id: GENERATE_VIDEO, name: 'GENERATE_VIDEO', display_name: 'Generate video', description: 'Makes a video.' },
]

let wrapper
beforeEach(() => {
  api.getWorkflowAgentUsage.mockResolvedValue({ data: { agent: HELPER, workflows: 2, this_workflow: false } })
  api.getLlmModels.mockResolvedValue({ data: [{ id: GPT_FAST, name: 'GPT Fast', provider_name: 'OpenAI' }] })
  // The agent editor's tool catalog, two pages (utils/toolDefinitions.js follows `next`).
  api.get.mockImplementation(async (url) => (url === '/tools/definitions/'
    ? { data: { results: TOOLS.slice(0, 2), next: 'http://localhost/api/tools/definitions/?page=2' } }
    : { data: { results: TOOLS.slice(2), next: null } }))
})
afterEach(() => {
  wrapper?.unmount(); wrapper = null
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

async function mountStep(data, { agents = AGENTS, validation = null } = {}) {
  const ctx = editorHarness({
    nodeId: 'ask', nodes: [{ id: 'ask', type: 'agent.run', data }], agents: [...agents], validation,
    render: () => h(AgentRunSettings, { section: 'agent' }),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body, global: { stubs: { ModelPicker: ModelPickerStub } } })
  await flushPromises()
  return ctx
}
const rows = () => wrapper.findAll('label.arp-row')
const row = (name) => rows().find((r) => r.find('.arp-name').text() === name)
const bodyButton = (text) => [...document.body.querySelectorAll('button')].find((b) => b.textContent.trim() === text)

describe('AgentRunPicker (ADM-1465)', () => {
  it("lists the person's agents with their model and number of tools", async () => {
    await mountStep({ prompt: 'Go' })
    expect(rows().map((r) => r.find('.arp-name').text())).toEqual(['Helper', 'Bare', 'Solo'])
    expect(row('Helper').text()).toContain('GPT Fast')
    expect(row('Helper').text()).toContain('2 tools')
    expect(row('Solo').text()).toContain('1 tool')
    expect(row('Solo').text()).not.toContain('1 tools')
    expect(wrapper.text()).toContain('Just need one prompt? Use the Model call step.')
  })

  it('marks an agent with no model, problem first, and it can still be chosen', async () => {
    const ctx = await mountStep({ prompt: 'Go' })
    const meta = row('Bare').find('.arp-meta')
    expect(meta.text().startsWith('No model. Open the editor to set one.')).toBe(true)
    expect(row('Helper').text()).not.toContain('No model')
    await row('Bare').find('input[type="radio"]').setValue(true)
    expect(ctx.editor.data.value).toMatchObject({ agent_id: BARE, agent_name: 'Bare' })
    // The step's summary says it too.
    expect(wrapper.find('.arp-sum').text()).toContain('No model. Open the editor to set one.')
  })

  it("shows the server's agent.no_model finding under the list", async () => {
    await mountStep({ agent_id: BARE, prompt: 'Go' }, {
      validation: { errors: [{ node_id: 'ask', path: 'data.agent_id', code: 'agent.no_model', message: "The agent 'Bare' has no model, so this step cannot run." }] },
    })
    expect(wrapper.find('.arp-errs').text()).toContain("The agent 'Bare' has no model")
  })

  it('the chosen agent shows its summary, the editor link (new tab) and "Used by N workflows"', async () => {
    await mountStep({ agent_id: HELPER, agent_name: 'Helper', prompt: 'Go' })
    const sum = wrapper.find('.arp-sum')
    expect(sum.find('h3').text()).toBe('Helper')
    expect(sum.text()).toContain('GPT Fast')
    expect(sum.text()).toContain('2 tools')
    const link = sum.find('a.arp-link')
    expect(link.attributes('href')).toBe(`/dashboard/agents/${HELPER}/editor`)
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toContain('noopener')
    // The workflow being edited (HARNESS_WORKFLOW_ID) is asked about; it does not use the agent yet, so it is added: 2 + 1.
    expect(api.getWorkflowAgentUsage).toHaveBeenCalledWith(HELPER, HARNESS_WORKFLOW_ID)
    expect(sum.find('[data-test="arp-used"]').text()).toBe('Used by 3 workflows')
  })

  it('counts this workflow once when its saved graph already uses the agent', async () => {
    api.getWorkflowAgentUsage.mockResolvedValue({ data: { agent: HELPER, workflows: 1, this_workflow: true } })
    await mountStep({ agent_id: HELPER, prompt: 'Go' })
    expect(wrapper.find('[data-test="arp-used"]').text()).toBe('Used by 1 workflow')
  })

  it('leaves the count out when it cannot be read', async () => {
    api.getWorkflowAgentUsage.mockRejectedValue({ response: { status: 404 } })
    await mountStep({ agent_id: HELPER, prompt: 'Go' })
    expect(wrapper.find('.arp-sum').exists()).toBe(true)
    expect(wrapper.find('[data-test="arp-used"]').exists()).toBe(false)
  })

  it('reads the agent and the count again when the window gets the focus back', async () => {
    const ctx = await mountStep({ agent_id: HELPER, prompt: 'Go' })
    ctx.doc.reloadAgents.mockImplementation(async () => {
      ctx.doc.agents.value = [{ ...AGENTS[0], default_model_name: 'GPT Large', tools_count: 5 }, ...AGENTS.slice(1)]
      return true
    })
    api.getWorkflowAgentUsage.mockResolvedValue({ data: { agent: HELPER, workflows: 4, this_workflow: true } })
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(ctx.doc.reloadAgents).toHaveBeenCalledTimes(1)
    const sum = wrapper.find('.arp-sum').text()
    expect(sum).toContain('GPT Large')
    expect(sum).toContain('5 tools')
    expect(sum).toContain('Used by 4 workflows')
  })

  it('a saved agent that is not in the list is said so', async () => {
    await mountStep({ agent_id: GONE_AGENT, prompt: 'Go' })
    expect(wrapper.text()).toContain('This step\'s agent is not in your list for this workspace.')
    expect(wrapper.find('.arp-sum').exists()).toBe(false)
    expect(wrapper.text()).not.toContain(GONE_AGENT)
  })

  it('New agent makes a normal agent with the agent API and chooses it on the step', async () => {
    const ctx = await mountStep({ prompt: 'Go' })
    const created = { id: MAILER, name: 'Mailer', default_model: GPT_FAST, default_model_name: 'GPT Fast', tools_count: 0 }
    api.post.mockResolvedValue({ data: created })
    ctx.doc.reloadAgents.mockImplementation(async () => { ctx.doc.agents.value = [created, ...AGENTS]; return true })
    await wrapper.find('button.arp-add').trigger('click')
    await flushPromises()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('New agent')
    expect(api.getLlmModels).toHaveBeenCalledWith({ with_slots: 1 })
    // Create with nothing filled in: both required fields say so, and nothing is sent.
    bodyButton('Create agent').click()
    await flushPromises()
    expect(dialog.textContent).toContain('Give the agent a name.')
    expect(api.post).not.toHaveBeenCalled()
    const name = document.body.querySelector('input[id$="-name"]')
    name.value = 'Mailer'; name.dispatchEvent(new Event('input'))
    const instructions = document.body.querySelector('textarea[id$="-instructions"]')
    instructions.value = 'You write short replies.'; instructions.dispatchEvent(new Event('input'))
    bodyButton('Create agent').click()
    await flushPromises()
    expect(dialog.textContent).toContain('Choose the model the agent runs on.')
    expect(api.post).not.toHaveBeenCalled()
    document.body.querySelector('button.model-stub').click()
    await flushPromises()
    bodyButton('Create agent').click()
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith('/agents/', {
      name: 'Mailer', system_prompt_template: 'You write short replies.', default_model: GPT_FAST, agent_run_mode: 'manual',
    })
    expect(ctx.editor.data.value).toMatchObject({ agent_id: MAILER, agent_name: 'Mailer' })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(row('Mailer').find('input').element.checked).toBe(true)
  })

  it("shows the server's refusal and keeps the dialog open", async () => {
    const ctx = await mountStep({ prompt: 'Go' })
    api.post.mockRejectedValue({ response: { status: 400, data: { name: ['An agent with this name already exists.'] } } })
    await wrapper.find('button.arp-add').trigger('click')
    await flushPromises()
    const name = document.body.querySelector('input[id$="-name"]')
    name.value = 'Helper'; name.dispatchEvent(new Event('input'))
    document.body.querySelector('button.model-stub').click()
    await flushPromises()
    bodyButton('Create agent').click()
    await flushPromises()
    expect(document.body.querySelector('[role="dialog"] [role="alert"]').textContent).toContain('An agent with this name already exists.')
    expect(ctx.editor.data.value.agent_id).toBeUndefined()
  })

  it('chooses tools and a tool-set switch, and sends them in the one create', async () => {
    const ctx = await mountStep({ prompt: 'Go' })
    api.post.mockResolvedValue({ data: { id: RESEARCHER, name: 'Researcher', default_model: GPT_FAST, tools_count: 2 } })
    await wrapper.find('button.arp-add').trigger('click')
    await flushPromises()
    // Every page of the catalog is read.
    expect(api.get).toHaveBeenCalledWith('/tools/definitions/')
    expect(api.get).toHaveBeenCalledWith('/tools/definitions/?page=2')
    const toolRow = (label) => [...document.body.querySelectorAll('.wat-row')].find((r) => r.textContent.includes(label))
    expect(toolRow('Generate video')).toBeTruthy()
    // Search narrows the list to matching tools.
    const search = document.body.querySelector('input[aria-label="Search 3 tools"]')
    search.value = 'web'; search.dispatchEvent(new Event('input'))
    await flushPromises()
    expect([...document.body.querySelectorAll('.wat-row')].map((r) => r.querySelector('.wat-name').textContent)).toEqual(['Web search'])
    toolRow('Web search').querySelector('input').click()
    search.value = ''; search.dispatchEvent(new Event('input'))
    await flushPromises()
    toolRow('Send email').querySelector('input').click()
    await flushPromises()
    expect(document.body.textContent).toContain('2 tools chosen')
    const workflows = [...document.body.querySelectorAll('.wna-switch')].find((l) => l.textContent.includes('Workflows'))
    expect(workflows.querySelector('input').getAttribute('role')).toBe('switch')
    workflows.querySelector('input').click()
    const name = document.body.querySelector('input[id$="-name"]')
    name.value = 'Researcher'; name.dispatchEvent(new Event('input'))
    document.body.querySelector('button.model-stub').click()
    await flushPromises()
    bodyButton('Create agent').click()
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith('/agents/', {
      name: 'Researcher', system_prompt_template: '', default_model: GPT_FAST, agent_run_mode: 'manual',
      tool_ids: [WEB_SEARCH, SEND_EMAIL], workflows_enabled: true,
    })
    expect(ctx.editor.data.value).toMatchObject({ agent_id: RESEARCHER, agent_name: 'Researcher' })
  })

  it("shows the server's refusal of a tool that cannot be assigned, and makes nothing", async () => {
    const ctx = await mountStep({ prompt: 'Go' })
    api.post.mockRejectedValue({ response: { status: 400, data: { tool_ids: ["GENERATE_VIDEO come with the agent's Video Studio switch (Configure Autonomy & Safety); they are not assigned one by one."] } } })
    await wrapper.find('button.arp-add').trigger('click')
    await flushPromises()
    ;[...document.body.querySelectorAll('.wat-row')].find((r) => r.textContent.includes('Generate video')).querySelector('input').click()
    const name = document.body.querySelector('input[id$="-name"]')
    name.value = 'Video by hand'; name.dispatchEvent(new Event('input'))
    document.body.querySelector('button.model-stub').click()
    await flushPromises()
    bodyButton('Create agent').click()
    await flushPromises()
    expect(api.post.mock.calls[0][1].tool_ids).toEqual([GENERATE_VIDEO])
    expect(document.body.querySelector('[role="dialog"] .wna-refused').textContent)
      .toBe("GENERATE_VIDEO come with the agent's Video Studio switch (Configure Autonomy & Safety); they are not assigned one by one.")
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
    expect(ctx.editor.data.value.agent_id).toBeUndefined()
  })
})
