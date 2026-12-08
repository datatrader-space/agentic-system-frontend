// @vitest-environment jsdom
// ADM-1466: a Run agent step's Code workspace, one of the person's Let's Code projects (data.code_workspace), on the
// step's Agent tab below the agent and its workflows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import AgentRunSettings from './AgentRunSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'

const apiMock = vi.hoisted(() => ({}))
vi.mock('@/services/api', () => ({ default: apiMock }))

// Every id is a UUID, as the API names it (ADM-1452); the old number is the last digits.
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const SHOP_API = uuid(11)
const MOBILE_APP = uuid(12)
const GONE_PROJECT = uuid(99)
const CODER = uuid(7)
const OTHER_WS = uuid(4242)

const PROJECTS = [
  { repo_id: SHOP_API, name: 'shop-api', clone_ready: true },
  { repo_id: MOBILE_APP, name: 'mobile-app', clone_ready: false },
]

let wrapper
let wsSeq = 0
beforeEach(() => {
  // The list is kept per workspace for the page session: each test is its own workspace, so none reads another's list.
  wsSeq += 1
  localStorage.setItem('activeWorkspaceId', uuid(500 + wsSeq))
  Object.assign(apiMock, { get: vi.fn(), listProjects: vi.fn(async () => ({ data: { projects: PROJECTS } })) })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; localStorage.clear() })

async function mountStep(data, { section = 'agent', validation = null, workspace = undefined } = {}) {
  const ctx = editorHarness({ nodeId: 'code', nodes: [{ id: 'code', type: 'agent.run', data }], agents: [{ id: CODER, name: 'Coder' }],
                              validation, render: () => h(AgentRunSettings, { section }) })
  if (workspace !== undefined) ctx.doc.meta.workspace = workspace
  wrapper = mount(ctx.Host, { attachTo: document.body })
  await flushPromises()
  return ctx
}
const picker = () => wrapper.find('select[id$="-cw"]')
const optionTexts = () => picker().findAll('option').map((o) => o.text())
const savedData = (ctx) => ctx.doc.nodes.value.find((n) => n.id === 'code').data

describe('CodeWorkspaceField: a Run agent step works in a Let\'s Code project (ADM-1466)', () => {
  it('lists the person\'s projects with None first; a project still being prepared cannot be picked', async () => {
    await mountStep({ agent_id: CODER, prompt: 'Go' })
    expect(apiMock.listProjects).toHaveBeenCalledTimes(1)
    expect(picker().element.value).toBe('')
    expect(optionTexts()).toEqual(['None', 'shop-api', 'mobile-app (not ready yet)'])
    expect(picker().find(`option[value="${MOBILE_APP}"]`).element.disabled).toBe(true)
    expect(wrapper.text()).toContain("Optional: a Let's Code project the agent works in")
  })

  it('sits below the agent picker on the Agent tab, and not on the Settings tab', async () => {
    await mountStep({ agent_id: CODER, prompt: 'Go' })
    const controls = [...document.body.querySelectorAll('select')].map((s) => s.id)
    expect(controls.findIndex((id) => id.endsWith('-agent'))).toBeLessThan(controls.findIndex((id) => id.endsWith('-cw')))
    wrapper.unmount()
    await mountStep({ agent_id: CODER, prompt: 'Go' }, { section: 'settings' })
    expect(picker().exists()).toBe(false)
  })

  it('picking a project writes its id (its UUID, ADM-1452); Save is one undoable change; None writes null', async () => {
    const ctx = await mountStep({ agent_id: CODER, prompt: 'Go', code_workspace: null })
    await picker().setValue(SHOP_API)
    expect(ctx.editor.data.value.code_workspace).toBe(SHOP_API)
    ctx.save()
    expect(savedData(ctx).code_workspace).toBe(SHOP_API)
    expect(ctx.history.past.value).toHaveLength(1)
    await picker().setValue('')
    ctx.save()
    expect(savedData(ctx).code_workspace).toBeNull()
    ctx.history.undo()
    expect(savedData(ctx).code_workspace).toBe(SHOP_API)
  })

  it('keeps a saved project that is no longer listed, marked, so it can be changed', async () => {
    await mountStep({ agent_id: CODER, prompt: 'Go', code_workspace: GONE_PROJECT })
    expect(picker().element.value).toBe(GONE_PROJECT)
    expect(optionTexts()).toContain('A project not found in your projects')
  })

  it("shows the server's code_workspace.unknown finding under the field", async () => {
    const validation = { errors: [{ node_id: 'code', path: 'data.code_workspace', code: 'code_workspace.unknown',
                                    message: 'The Code workspace of this step was not found among your Let\'s Code projects.' }] }
    await mountStep({ agent_id: CODER, prompt: 'Go', code_workspace: GONE_PROJECT }, { validation })
    expect(wrapper.find('.fs-errs').text()).toContain('was not found among your Let\'s Code projects')
  })

  it('offers no project of the page\'s workspace in a workflow of another workspace (fail closed)', async () => {
    await mountStep({ agent_id: CODER, prompt: 'Go' }, { workspace: OTHER_WS })
    expect(apiMock.listProjects).not.toHaveBeenCalled()
    expect(picker().element.disabled).toBe(true)
    expect(optionTexts()).toEqual(['None'])
    expect(wrapper.text()).toContain('This workflow is in another workspace')
  })

  it('says when the projects could not be loaded, and Try again asks again', async () => {
    apiMock.listProjects = vi.fn(async () => { throw Object.assign(new Error('x'), { response: { status: 500, data: {} } }) })
    await mountStep({ agent_id: CODER, prompt: 'Go' })
    expect(wrapper.text()).toContain('The projects could not be loaded (error 500).')
    apiMock.listProjects = vi.fn(async () => ({ data: { projects: PROJECTS } }))
    await wrapper.find('.cw-link').trigger('click')
    await flushPromises()
    expect(optionTexts()).toContain('shop-api')
  })
})
