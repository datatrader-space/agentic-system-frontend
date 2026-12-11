// @vitest-environment jsdom
// ADM-1548: a GitHub trigger's settings (backend github_events.py, github_webhooks.py): every event grouped with a
// search, the Actions filter for the chosen events, the repository (typed or picked), and the webhook on GitHub (AADML
// adds it, its state and Register again, or the manual steps).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import GithubTriggerSettings from './GithubTriggerSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })), githubListRepos: vi.fn() } }))

const EVENTS = [
  { event_type: 'push', label: 'Code is pushed', group: 'Code', actions: [], provider: 'github' },
  { event_type: 'pull_request', label: 'A pull request is opened, closed or changed', group: 'Pull requests', actions: ['closed', 'opened', 'synchronize'], provider: 'github' },
  { event_type: 'issues', label: 'An issue is opened, closed or changed', group: 'Issues', actions: ['closed', 'opened'], provider: 'github' },
  { event_type: 'workflow_run', label: 'A GitHub Actions workflow run starts or ends', group: 'CI/CD', actions: ['completed'], provider: 'github' },
]
let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountGh(data = {}, { triggers = [{ node_id: 'gh', kind: 'connector' }], api, listRepos, readOnly = false } = {}) {
  const ctx = editorHarness({
    nodeId: 'gh', readOnly, nodes: [{ id: 'gh', type: 'trigger.connector', data: { provider: 'github', ...data } }], triggers,
    render: () => h(GithubTriggerSettings, { events: EVENTS, path: '/api/workflow-graph-connectors/abc/', ...(api ? { api } : {}), ...(listRepos ? { listRepos } : {}) }),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const saved = (ctx) => ctx.doc.nodes.value[0].data
const box = (label) => wrapper.findAll('.gt-ev').find((l) => l.text().includes(label)).get('input')
const act = (name) => wrapper.findAll('.gt-act').find((l) => l.text() === name).get('input')

describe('GithubTriggerSettings', () => {
  it('shows every event in its group, in the server order of groups, and searches them', async () => {
    mountGh()
    expect(wrapper.findAll('.gt-sum').map((s) => s.text())).toEqual(['Code1', 'Pull requests1', 'Issues1', 'CI/CD1'])
    expect(wrapper.text()).toContain('None chosen: every event the webhook sends starts the workflow.')
    await wrapper.get('input[name="github-event-search"]').setValue('pull')
    expect(wrapper.findAll('.gt-ev').map((e) => e.find('code').text())).toEqual(['pull_request'])
    await wrapper.get('input[name="github-event-search"]').setValue('nothing-like-it')
    expect(wrapper.text()).toContain('No event matches')
  })

  it('ticking events saves event_types; the actions are offered for them and saved', async () => {
    const ctx = mountGh({ registration: 'manual' })
    expect(wrapper.findAll('.gt-act')).toHaveLength(0)
    await box('A pull request').setValue(true)
    await box('An issue').setValue(true)
    expect(wrapper.findAll('.gt-act').map((a) => a.text())).toEqual(['closed', 'opened', 'synchronize'])
    await act('closed').setValue(true)
    ctx.save()
    expect(saved(ctx).event_types).toEqual(['pull_request', 'issues'])
    expect(saved(ctx).actions).toEqual(['closed'])
  })

  it('an older single event_type shows ticked; the first change writes event_types and drops it', async () => {
    const ctx = mountGh({ event_type: 'push' })
    expect(box('Code is pushed').element.checked).toBe(true)
    await box('A GitHub Actions').setValue(true)
    ctx.save()
    expect(saved(ctx).event_types).toEqual(['push', 'workflow_run'])
    expect('event_type' in saved(ctx)).toBe(false)
  })

  it('an action no chosen event carries any more goes with the event', async () => {
    const ctx = mountGh({ event_types: ['pull_request'], actions: ['synchronize'] })
    await box('A pull request').setValue(false)
    ctx.save()
    expect(saved(ctx).actions).toEqual([])
  })

  it('the repository is typed or picked from the GitHub sign-in, checked as owner/name', async () => {
    const listRepos = vi.fn(async () => ({ data: { repositories: [{ full_name: 'octo/site' }, { full_name: 'octo/docs' }] } }))
    const ctx = mountGh({ registration: 'dynamic', event_types: ['push'] }, { listRepos })
    expect(wrapper.text()).toContain('Name the repository AADML adds the webhook to.')
    const input = wrapper.get('input[name="github-repository"]')
    await input.trigger('focus')
    await flushPromises()
    expect(listRepos).toHaveBeenCalledTimes(1)
    expect(wrapper.findAll('datalist option').map((o) => o.attributes('value'))).toEqual(['octo/site', 'octo/docs'])
    await input.setValue('not a repo')
    expect(wrapper.text()).toContain('Write it as owner/name')
    await input.setValue('octo/site')
    ctx.save()
    expect(saved(ctx).repository).toBe('octo/site')
  })

  it('without a GitHub sign-in, the repository is typed and the page says how to pick', async () => {
    const listRepos = vi.fn(async () => { throw Object.assign(new Error('x'), { response: { status: 400, data: { github_not_connected: true } } }) })
    mountGh({}, { listRepos })
    await wrapper.get('input[name="github-repository"]').trigger('focus')
    await flushPromises()
    expect(wrapper.text()).toContain('Connect GitHub (Connectors) to pick from your repositories')
  })

  it('dynamic: the state says the hook id; Register again asks the server and shows its answer', async () => {
    const api = { registerTrigger: vi.fn(async () => ({ data: { github_webhook: { state: 'registered', hook_id: 4242, repository: 'octo/site' } } })) }
    mountGh({ registration: 'dynamic', repository: 'octo/site', event_types: ['push'] },
      { triggers: [{ node_id: 'gh', kind: 'connector', github_webhook: { state: 'pending' } }], api })
    expect(wrapper.get('.gt-badge').text()).toBe('Adding to GitHub…')
    await wrapper.get('.gt-btn').trigger('click')
    await flushPromises()
    expect(api.registerTrigger).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001', 'gh')
    expect(wrapper.get('.gt-badge').text()).toBe('Registered on GitHub (hook id 4242)')
  })

  it("GitHub's refusal is said with the way to add it by hand", async () => {
    const ctx = mountGh({ registration: 'dynamic', repository: 'octo/site', event_types: ['push'] }, {
      triggers: [{ node_id: 'gh', kind: 'connector', github_webhook: { state: 'error', error: 'GitHub refused to add the webhook to octo/site (403).' } }],
    })
    expect(wrapper.get('.gt-badge').text()).toBe('GitHub refused')
    expect(wrapper.get('[role="alert"]').text()).toContain('(403)')
    await wrapper.findAll('.gt-link').find((b) => b.text() === 'I add it myself').trigger('click')
    ctx.save()
    expect(saved(ctx).registration).toBe('manual')
    expect(wrapper.findAll('.gt-steps > li')).toHaveLength(5)
  })

  it('manual: five steps with the payload URL, application/json and the chosen events', () => {
    mountGh({ registration: 'manual', event_types: ['pull_request'] })
    const steps = wrapper.findAll('.gt-steps > li').map((li) => li.text())
    expect(steps[0]).toContain('Settings, then Webhooks, then Add webhook')
    expect(steps[1]).toContain(`${window.location.origin}/api/workflow-graph-connectors/abc/`)
    expect(steps[2]).toContain('application/json')
    expect(steps[4]).toContain('pull_request')
  })

  it('an unsaved trigger is told to save first; a viewer gets no Register again', () => {
    mountGh({ registration: 'dynamic', repository: 'octo/site', event_types: ['push'] }, { triggers: [] })
    expect(wrapper.text()).toContain('Save the workflow to add it.')
    wrapper.unmount()
    mountGh({ registration: 'dynamic', repository: 'octo/site', event_types: ['push'] }, { readOnly: true })
    expect(wrapper.find('.gt-btn').exists()).toBe(false)
  })
})
