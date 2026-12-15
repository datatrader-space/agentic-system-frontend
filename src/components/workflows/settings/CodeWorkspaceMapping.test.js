// @vitest-environment jsdom
// ADM-1520: the Coding agent step's project chosen per run (backend plan §3 and §5): One project, By Jira project
// ({ from, map, default }) or Template, switched without losing the chosen project; and the preview settings.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import PresetCodingSettings from './PresetCodingSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'

const apiMock = vi.hoisted(() => ({}))
vi.mock('@/services/api', () => ({ default: apiMock }))

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const SHOP = uuid(11)
const WEB = uuid(12)
const PROJECTS = [{ repo_id: SHOP, name: 'shop-api', clone_ready: true }, { repo_id: WEB, name: 'web', clone_ready: true }]

let wrapper
let wsSeq = 0
beforeEach(() => {
  wsSeq += 1
  localStorage.setItem('activeWorkspaceId', uuid(700 + wsSeq))
  Object.assign(apiMock, { get: vi.fn(), listProjects: vi.fn(async () => ({ data: { projects: PROJECTS } })) })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; localStorage.clear() })

async function mountCoding(data) {
  const ctx = editorHarness({ nodeId: 'code', nodes: [{ id: 'code', type: 'agent.run', data: { preset: 'coding', ...data } }], render: () => h(PresetCodingSettings) })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  await flushPromises()
  return ctx
}
const modeBtn = (label) => wrapper.findAll('.pcs-mode').find((b) => b.text() === label)
const saved = (ctx) => ctx.doc.nodes.value[0].data

describe('Coding agent step: the project per run', () => {
  it('opens on the saved mode', async () => {
    await mountCoding({ code_workspace: { from: '{{trigger.issue.fields.project.key}}', map: { ADM: SHOP }, default: null } })
    expect(modeBtn('By Jira project').attributes('aria-checked')).toBe('true')
    expect(wrapper.findAll('.cm-row:not(.cm-head)')).toHaveLength(1)
  })

  it('By Jira project keeps the chosen project as the default, and rows write { from, map, default }', async () => {
    const ctx = await mountCoding({ code_workspace: SHOP })
    await modeBtn('By Jira project').trigger('click')
    expect(wrapper.text()).toContain('Add a row: the step needs at least one value mapped.')
    await wrapper.get('.cm-add').trigger('click')
    const row = wrapper.findAll('.cm-row:not(.cm-head)')[0]
    await row.get('input').setValue('ADM')
    await row.get('select').setValue(WEB)
    ctx.save()
    expect(saved(ctx).code_workspace).toEqual({ from: '{{trigger.issue.fields.project.key}}', map: { ADM: WEB }, default: SHOP })
  })

  it('a row without its project, or a value mapped twice, is reported on its row', async () => {
    await mountCoding({ code_workspace: { from: '{{x}}', map: { ADM: SHOP }, default: null } })
    await wrapper.get('.cm-add').trigger('click')
    const rows = wrapper.findAll('.cm-row:not(.cm-head)')
    await rows[1].get('input').setValue('ADM')
    expect(wrapper.text()).toContain("Choose the Let's Code project.")
    await rows[1].get('select').setValue(WEB)
    expect(wrapper.text()).toContain('This value is mapped above.')
  })

  it('Template saves the {{ }} value; back to One project restores the mapping default', async () => {
    const ctx = await mountCoding({ code_workspace: { from: '{{x}}', map: { ADM: SHOP }, default: WEB } })
    await modeBtn('One project').trigger('click')
    ctx.save()
    expect(saved(ctx).code_workspace).toBe(WEB)
    await modeBtn('Template').trigger('click')
    expect(wrapper.text()).toContain('Write a {{ }} value, or choose One project.')
  })

  it('ADM-1553: the pull request description is saved as written, a {{ }} template included', async () => {
    const ctx = await mountCoding({ code_workspace: SHOP, pull_request: 'draft' })
    const field = wrapper.get('input[placeholder="Closes #{{trigger.ticket.number}}"]')
    expect(wrapper.text()).toContain('Pull request description')
    await field.setValue('Closes #{{trigger.ticket.number}}')
    ctx.save()
    expect(saved(ctx).pull_request_body).toBe('Closes #{{trigger.ticket.number}}')
  })

  it('Start a preview saves { command, port, cwd } and checks the port', async () => {
    const ctx = await mountCoding({ code_workspace: SHOP })
    const sw = wrapper.findAll('input[role="switch"]').find((i) => i.element.closest('label').textContent.includes('Start a preview'))
    await sw.setValue(true)
    await wrapper.get('input[name="preview-port"]').setValue('70000')
    expect(wrapper.text()).toContain('A port from 1 to 65535.')
    await wrapper.get('input[name="preview-port"]').setValue('5173')
    await wrapper.get('input[name="preview-cwd"]').setValue('apps/web')
    ctx.save()
    expect(saved(ctx).preview).toEqual({ command: 'npm run dev', port: 5173, cwd: 'apps/web' })
    await sw.setValue(false)
    ctx.save()
    expect('preview' in saved(ctx)).toBe(false)
  })
})
