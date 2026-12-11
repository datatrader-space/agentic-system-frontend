// @vitest-environment jsdom
// The skill picker (ADM-1549): an AI Agent's Skills + lists the built-in skills and the person's own skills of the
// active workspace, grouped "Built-in" and "Your skills", with search; a skill the agent has cannot be chosen again.
import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const { default: WfSkillPickerPanel } = await import('./WfSkillPickerPanel.vue')

const BUILTIN = { id: '00000000-0000-4000-8000-0000000000a1', name: 'Release notes', description: 'Write release notes from a diff', source: 'builtin' }
const OTHER_BUILTIN = { id: '00000000-0000-4000-8000-0000000000a2', name: 'Code review', description: 'Review a pull request', source: 'builtin' }
const MINE = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Our tone', description: 'How we write to customers', source: 'workspace' }

function panel({ skills = [BUILTIN, OTHER_BUILTIN, MINE], attached = new Set(), fail = false } = {}) {
  const api = { getWorkflowAiSkills: vi.fn(() => (fail ? Promise.reject(new Error('x')) : Promise.resolve({ data: { workspace: 'w', skills } }))) }
  const w = mount(WfSkillPickerPanel, { attachTo: document.body, props: { api, attached }, global: { stubs: { Icon: true } } })
  return { w, api }
}
const groupOf = (w) => w.findAll('.wfp-group').map((g) => g.text())
const labels = (w) => w.findAll('.wfp-row__label').map((x) => x.text())

describe('WfSkillPickerPanel', () => {
  it('loads the skills and lists them under Built-in and Your skills', async () => {
    const { w, api } = panel()
    await flushPromises()
    expect(api.getWorkflowAiSkills).toHaveBeenCalledTimes(1)
    expect(groupOf(w)).toEqual(['Built-in', 'Your skills'])
    expect(labels(w)).toEqual(['Release notes', 'Code review', 'Our tone'])
    w.unmount()
  })

  it('search matches a name or a description, and Enter chooses the first match', async () => {
    const { w } = panel()
    await flushPromises()
    await w.find('input[type="search"]').setValue('customers')
    expect(labels(w)).toEqual(['Our tone'])
    expect(w.text()).toContain('No built-in skill matches.')
    await w.find('input[type="search"]').trigger('keydown', { key: 'Enter' })
    expect(w.emitted('choose')[0][0]).toEqual({ skill: MINE })
    w.unmount()
  })

  it('a skill the agent has is listed but cannot be chosen again', async () => {
    const { w } = panel({ attached: new Set([BUILTIN.id.toLowerCase()]) })
    await flushPromises()
    const row = w.findAll('.wfp-row__main')[0]
    expect(row.attributes('aria-disabled')).toBe('true')
    expect(w.text()).toContain('This agent already has this skill')
    await row.trigger('click')
    expect(w.emitted('choose')).toBeUndefined()
    await w.findAll('.wfp-row__main')[1].trigger('click')
    expect(w.emitted('choose')[0][0]).toEqual({ skill: OTHER_BUILTIN })
    w.unmount()
  })

  it('says when the person has no skills of their own, and a failed load can be tried again', async () => {
    const { w } = panel({ skills: [BUILTIN] })
    await flushPromises()
    expect(w.text()).toContain('You have no skills in this workspace yet.')
    w.unmount()
    const failed = panel({ fail: true })
    await flushPromises()
    expect(failed.w.find('[role="alert"]').text()).toContain('The skills could not be loaded.')
    failed.api.getWorkflowAiSkills.mockResolvedValue({ data: { skills: [MINE] } })
    await failed.w.find('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(labels(failed.w)).toEqual(['Our tone'])
    failed.w.unmount()
  })
})
