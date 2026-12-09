// @vitest-environment jsdom
// ADM-1520: the two option lists the backend's step fields name (steps.py): `codeProjects` (Roll back deployment's
// project: the person's Let's Code projects of the ACTIVE workspace, none for another workspace's workflow) and
// `connectorEvents` (a Jira trigger's events, from the apps catalog for the step's provider), drawn by SchemaForm.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import SchemaForm from '../SchemaForm.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import { WF_NODE_DEFS } from '@/config/wfNodeDefinitions'

const apiMock = vi.hoisted(() => ({}))
vi.mock('@/services/api', () => ({ default: apiMock }))

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const SHOP = uuid(11)
let wrapper
let wsSeq = 0
let ws
beforeEach(() => {
  wsSeq += 1
  ws = uuid(900 + wsSeq)
  localStorage.setItem('activeWorkspaceId', ws)
  Object.assign(apiMock, { get: vi.fn(), listProjects: vi.fn(async () => ({ data: { projects: [{ repo_id: SHOP, name: 'shop', clone_ready: true }] } })) })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; localStorage.clear() })

async function mountForm(type, data, { workspace, apps = [], only } = {}) {
  const fields = WF_NODE_DEFS[type].fields.filter((f) => !only || only.includes(f.key))
  const ctx = editorHarness({ nodeId: 'n', nodes: [{ id: 'n', type, data }], apps, ...(workspace ? { workspace } : {}), render: () => h(SchemaForm, { fields }) })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  await flushPromises()
  return ctx
}

describe('the ADM-1520 option lists', () => {
  it("Roll back deployment offers the person's projects of the active workspace and saves the chosen id", async () => {
    const ctx = await mountForm('action.rollback_deployment', { code_workspace: null }, { workspace: undefined })
    expect(apiMock.listProjects).toHaveBeenCalled()
    const select = wrapper.get('select')
    expect(select.findAll('option').map((o) => o.text())).toContain('shop')
    const i = select.findAll('option').findIndex((o) => o.text() === 'shop')
    await select.setValue(select.findAll('option')[i].element.value)
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.code_workspace).toBe(SHOP)
  })

  it("another workspace's workflow is offered no project and loads none", async () => {
    await mountForm('action.rollback_deployment', { code_workspace: null }, { workspace: uuid(4242) })
    expect(apiMock.listProjects).not.toHaveBeenCalled()
    expect(wrapper.get('select').findAll('option').map((o) => o.text())).not.toContain('shop')
  })

  it("a Jira trigger's events come from the catalog for its provider, and the list is saved as a list", async () => {
    const apps = [{ key: 'connector.jira', events: [{ event_type: 'comment_created', label: 'A comment is added', provider: 'jira' }] },
      { key: 'connector.github', events: [{ event_type: 'push', label: 'Push', provider: 'github' }] }]
    const ctx = await mountForm('trigger.connector', { provider: 'jira' }, { apps, only: ['event_types', 'projects'] })
    expect(ctx.editor.lists.value.connectorEvents).toEqual([['comment_created', 'A comment is added']])
    expect(wrapper.findAll('datalist option').map((o) => o.attributes('value'))).toContain('comment_created')
    const projects = wrapper.findAll('input[type="text"]').at(-1)
    await projects.setValue('ADM, WEB, ')
    expect(projects.element.value).toBe('ADM, WEB, ')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.projects).toEqual(['ADM', 'WEB'])
  })
})
