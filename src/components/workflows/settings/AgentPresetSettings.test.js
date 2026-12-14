// @vitest-environment jsdom
// ADM-1471 part B: each built-in agent step's own settings panel (Coding, Video, Training Data agent), its fields
// written into the step's data through the node editor, with no agent to pick.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import NodeSettings from './NodeSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'

const apiMock = vi.hoisted(() => ({}))
vi.mock('@/services/api', () => ({ default: apiMock }))

// Every id is a UUID, as the API names it (ADM-1452); the old number is the last digits.
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const SHOP_API = uuid(11)
const KLING_ROUTE = uuid(4)
const SHELF_PHOTOS = uuid(7)
const GONE_PROJECT = uuid(55)
const OTHER_WS = uuid(12345)

const LETS_CODE = [{ repo_id: SHOP_API, name: 'shop-api', clone_ready: true }]
const ROUTES = [
  { kind: 'video', route_id: KLING_ROUTE, model: 'kwaivgi/kling-v3.0-pro', name: 'Kling 3.0 Pro', price_label: '~$0.67 for 5 s at 720p',
    price_usd: 0.672, ready: true,
    schema: { properties: { duration: { enum: [5, 10] }, resolution: { enum: ['720p'] }, aspect_ratio: { enum: ['16:9', '9:16'] } } } },
  { kind: 'video', route_id: uuid(6), model: 'alibaba/wan-3.0', name: 'Wan 3.0', price_label: '~$0.30 for 5 s', price_usd: 0.3, ready: true,
    schema: { properties: { duration: { enum: [4, 8] }, aspect_ratio: { enum: ['16:9'] } } } },
  { kind: 'video', route_id: uuid(9), model: 'not/ready', name: 'Not ready', ready: false, schema: {} },
]
const PROJECTS = [{ id: SHELF_PHOTOS, ref: `~${SHELF_PHOTOS}`, name: 'Shelf photos', task_label: 'Find objects' }]
const VERSIONS = [{ name: 'train_val-v2', kind_label: 'Train and validation', photos: 120, title: '' }]

let wrapper
let wsSeq = 0
beforeEach(() => {
  wsSeq += 1
  localStorage.setItem('activeWorkspaceId', uuid(900 + wsSeq))
  Object.assign(apiMock, {
    listProjects: vi.fn(async () => ({ data: { projects: LETS_CODE } })),
    getStudioRoutes: vi.fn(async () => ({ data: { routes: ROUTES } })),
    getStudioQuote: vi.fn(async () => ({ data: { pricing_status: 'estimate', estimate_usd: '0.6720', max_usd: '1.0' } })),
    get: vi.fn(async (url) => ({ data: url.endsWith('/versions/') ? { versions: VERSIONS } : { projects: PROJECTS } })),
  })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; localStorage.clear(); vi.useRealTimers() })

async function mountStep(data, { validation = null, workspace = undefined } = {}) {
  const ctx = editorHarness({ nodeId: 's', nodes: [{ id: 's', type: 'agent.run', data }], validation,
                              render: () => h(NodeSettings, { tab: 'settings' }) })
  if (workspace !== undefined) ctx.doc.meta.workspace = workspace
  wrapper = mount(ctx.Host, { attachTo: document.body })
  await flushPromises()
  return ctx
}
const select = (suffix) => wrapper.find(`select[id$="-${suffix}"]`)
const options = (suffix) => select(suffix).findAll('option').map((o) => o.text())

describe('AgentPresetSettings: a built-in agent step has its own panel and no agent to pick', () => {
  it('says which built-in agent runs it and what it hands on; the Agent step\'s own fields are not there', async () => {
    await mountStep({ preset: 'training_data', prompt: '', training_project: null })
    expect(wrapper.text()).toContain('Runs the built-in Training Assistant agent')
    expect(wrapper.text()).toContain('Hands to the next steps')
    for (const name of ['summary', 'dataset', 'labels', 'job_id', 'project']) expect(wrapper.text()).toContain(name)
    expect(wrapper.find('select[id$="-mode"]').exists()).toBe(false)            // no Output mode: its outputs are fixed
    expect(wrapper.text()).toContain('Task')
  })
})

describe('the Coding agent', () => {
  it('needs a Let\'s Code project; the pull request switch shows the branch name', async () => {
    const ctx = await mountStep({ preset: 'coding', prompt: 'Fix it', code_workspace: null, pull_request: false, branch: '' })
    expect(options('cw')).toEqual(['Choose a project', 'shop-api'])
    expect(wrapper.text()).toContain('Project')
    expect(wrapper.find('input[id$="-branch"]').exists()).toBe(false)
    await select('cw').setValue(SHOP_API)
    await wrapper.find('input[role="switch"]').setValue(true)
    expect(wrapper.text()).toContain('commits its changes on the branch below')
    await wrapper.find('input[id$="-branch"]').setValue('fix/login')
    expect(ctx.editor.data.value).toMatchObject({ code_workspace: SHOP_API, pull_request: true, branch: 'fix/login' })
    ctx.save()
    expect(ctx.doc.nodes.value[0].data).toMatchObject({ preset: 'coding', code_workspace: SHOP_API, pull_request: true, branch: 'fix/login' })
  })

  it('says a branch name git refuses before the server does', async () => {
    await mountStep({ preset: 'coding', prompt: 'Fix it', code_workspace: SHOP_API, pull_request: true, branch: 'bad..name' })
    expect(wrapper.text()).toContain('That branch name cannot be used.')
  })

  // ADM-1548: one branch per Jira issue, written as a template the server fills in when the step runs.
  it('takes a {{ }} template as the branch, with no git-name error, and says the example', async () => {
    const ctx = await mountStep({ preset: 'coding', prompt: 'Fix it', code_workspace: SHOP_API, pull_request: true, branch: '' })
    expect(wrapper.text()).toContain('automius/{{trigger.issue.key}}-{{trigger.issue.summary}}')
    await wrapper.find('input[id$="-branch"]').setValue('automius/{{trigger.issue.key}}-{{trigger.issue.summary}}')
    expect(wrapper.text()).not.toContain('That branch name cannot be used.')
    expect(wrapper.find('[id$="-branch"]').element.closest('.wvf')).not.toBeNull()   // the variable-pill field
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.branch).toBe('automius/{{trigger.issue.key}}-{{trigger.issue.summary}}')
  })

  // ADM-1548: a QA step reads and runs tests in the project, never edits it.
  it('Code access is Full by default and saves read_only', async () => {
    const ctx = await mountStep({ preset: 'coding', prompt: 'Check it', code_workspace: SHOP_API, pull_request: false, branch: '' })
    expect(options('ca')).toEqual(['Full', 'Read only: reads, searches and runs tests, never edits, commits or pushes'])
    expect(select('ca').element.value).toBe('full')
    await select('ca').setValue('read_only')
    expect(wrapper.text()).toContain('every edit, commit and push is refused')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.code_access).toBe('read_only')
  })
})

// ADM-1548: a draft pull request, its title, and pushing to an existing branch instead.
describe('the Coding agent: draft, title and existing branch', () => {
  const sw = (name) => wrapper.findAll('label.pcs-switch').find((l) => l.text() === name)?.find('input')

  it('the draft switch writes "draft" and back to true, and shows only while the pull request is on', async () => {
    const ctx = await mountStep({ preset: 'coding', prompt: 'Fix it', code_workspace: SHOP_API, pull_request: false, branch: '' })
    expect(sw('Open it as a draft')).toBeUndefined()
    await sw('Open a pull request').setValue(true)
    expect(ctx.editor.data.value.pull_request).toBe(true)
    await sw('Open it as a draft').setValue(true)
    expect(ctx.editor.data.value.pull_request).toBe('draft')
    expect(wrapper.text()).toContain('Mark pull request ready')
    await sw('Open it as a draft').setValue(false)
    expect(ctx.editor.data.value.pull_request).toBe(true)
  })

  it('turning the pull request off and on again keeps the draft, the branch and the title', async () => {
    const ctx = await mountStep({ preset: 'coding', prompt: 'Fix it', code_workspace: SHOP_API, pull_request: 'draft',
                                  branch: 'fix/x', pull_request_title: 'Fix x' })
    expect(sw('Open a pull request').element.checked).toBe(true)
    expect(sw('Open it as a draft').element.checked).toBe(true)
    await sw('Open a pull request').setValue(false)
    expect(ctx.editor.data.value).toMatchObject({ pull_request: false, branch: 'fix/x', pull_request_title: 'Fix x' })
    await sw('Open a pull request').setValue(true)
    expect(ctx.editor.data.value).toMatchObject({ pull_request: 'draft', branch: 'fix/x', pull_request_title: 'Fix x' })
    ctx.save()
    expect(ctx.doc.nodes.value[0].data).toMatchObject({ pull_request: 'draft', branch: 'fix/x', pull_request_title: 'Fix x' })
  })

  it('the pull request title is a {{ }} field that writes pull_request_title', async () => {
    const ctx = await mountStep({ preset: 'coding', prompt: 'Fix it', code_workspace: SHOP_API, pull_request: true, branch: '' })
    expect(wrapper.text()).toContain('Empty: the first line of the prompt.')
    const title = wrapper.find('input[id$="-prt"]')
    expect(title.element.closest('.wvf')).not.toBeNull()
    await title.setValue('{{trigger.issue.key}}: {{trigger.issue.summary}}')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.pull_request_title).toBe('{{trigger.issue.key}}: {{trigger.issue.summary}}')
  })

  it('an existing branch shows the required branch field, turns the pull request off, and the other way round', async () => {
    const ctx = await mountStep({ preset: 'coding', prompt: 'Fix it', code_workspace: SHOP_API, pull_request: false, branch: '' })
    expect(wrapper.find('input[id$="-branch"]').exists()).toBe(false)
    await sw('Work on an existing branch').setValue(true)
    expect(ctx.editor.data.value).toMatchObject({ existing_branch: true, pull_request: false })
    expect(wrapper.find('input[id$="-branch"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('(required)')
    expect(wrapper.text()).toContain('Name the existing branch to work on, for example {{steps.pr.head}}')
    await wrapper.find('input[id$="-branch"]').setValue('{{nodes.pr.output.result.head}}')
    expect(wrapper.text()).not.toContain('Name the existing branch to work on')
    await sw('Open a pull request').setValue(true)
    expect(ctx.editor.data.value).toMatchObject({ existing_branch: false, pull_request: true })
    expect(sw('Work on an existing branch')).toBeUndefined()
    ctx.save()
    expect(ctx.doc.nodes.value[0].data).toMatchObject({ existing_branch: false, pull_request: true, branch: '{{nodes.pr.output.result.head}}' })
  })
})

describe('the Video agent', () => {
  it('lists the ready video models with their price per second, and a chosen model limits the settings', async () => {
    const ctx = await mountStep({ preset: 'video', prompt: 'A lighthouse', video_model: '', duration: 5, resolution: '', aspect_ratio: '16:9' })
    expect(options('model')).toEqual(['Default video model', 'Kling 3.0 Pro · $0.134/s', 'Wan 3.0 · $0.060/s'])
    await select('model').setValue('alibaba/wan-3.0')
    // 5 s is not a length Wan makes: it goes to the model's first length; 16:9 is kept.
    expect(ctx.editor.data.value).toMatchObject({ video_model: 'alibaba/wan-3.0', duration: 4, aspect_ratio: '16:9' })
    expect(options('len')).toEqual(['4 s', '8 s'])
    expect(options('shape')).toEqual(["The model's default", '16:9'])
  })

  it('shows the cost line from the Studio\'s estimate for the chosen settings', async () => {
    await mountStep({ preset: 'video', prompt: 'A lighthouse', video_model: 'kwaivgi/kling-v3.0-pro', duration: 5, resolution: '720p', aspect_ratio: '9:16' })
    await new Promise((r) => setTimeout(r, 450))
    await flushPromises()
    expect(apiMock.getStudioQuote).toHaveBeenLastCalledWith({ kind: 'video', route_id: KLING_ROUTE, prompt: 'a video',
                                                              params: { duration: 5, resolution: '720p', aspect_ratio: '9:16' } })
    expect(wrapper.find('[role="status"]').text()).toBe('Each video costs about $0.67 (5 s, 720p, 9:16). You pay what the provider charges.')
  })

  it('keeps a saved model that is no longer offered, marked, and shows the server\'s finding', async () => {
    const validation = { errors: [{ node_id: 's', path: 'data.video_model', code: 'preset.video_model_unknown', message: 'The video model of this step is not one you can use now.' }] }
    await mountStep({ preset: 'video', prompt: 'x', video_model: 'gone/model', duration: 5 }, { validation })
    expect(options('model')).toContain('gone/model (not offered to you now)')
    expect(wrapper.text()).toContain('The video model of this step is not one you can use now.')
  })
})

describe('the Training Data agent', () => {
  it('picks a project of the active workspace and one of its dataset versions', async () => {
    const ctx = await mountStep({ preset: 'training_data', prompt: 'Label', training_project: null, dataset: null })
    expect(apiMock.get).toHaveBeenCalledWith('/training-data/app/projects/', { noCache: true })
    expect(options('project')).toEqual(['Choose a project', 'Shelf photos · Find objects'])
    expect(select('dataset').element.disabled).toBe(true)
    await select('project').setValue(SHELF_PHOTOS)
    await flushPromises()
    expect(apiMock.get).toHaveBeenCalledWith(`/training-data/app/projects/~${SHELF_PHOTOS}/versions/`, { noCache: true })
    await select('dataset').setValue('train_val-v2')
    expect(ctx.editor.data.value).toMatchObject({ training_project: SHELF_PHOTOS, dataset: 'train_val-v2' })
  })

  it('a workflow of another workspace offers none of this workspace\'s projects', async () => {
    await mountStep({ preset: 'training_data', prompt: 'Label', training_project: null }, { workspace: OTHER_WS })
    expect(apiMock.get).not.toHaveBeenCalled()
    expect(select('project').element.disabled).toBe(true)
    expect(wrapper.text()).toContain('This workflow is in another workspace')
  })

  it('a saved project that is not listed here stays shown, marked, with the server\'s finding', async () => {
    const validation = { errors: [{ node_id: 's', path: 'data.training_project', code: 'preset.project_unknown', message: 'The Training Data project of this step was not found.' }] }
    await mountStep({ preset: 'training_data', prompt: 'Label', training_project: GONE_PROJECT }, { validation })
    expect(options('project')).toContain('A project not found in this workspace')
    expect(wrapper.text()).toContain('The Training Data project of this step was not found.')
  })
})
