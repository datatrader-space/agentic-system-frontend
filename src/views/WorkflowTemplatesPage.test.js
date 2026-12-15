// @vitest-environment jsdom
// The Templates page (ADM-1413, plan §10.1): cards with the template's apps as round icons (named from
// /api/workflow-apps/, "+N" after three), the name, "Used N times"; a search by app or name; Examples and Team tabs; a
// card makes a workflow and opens it in the builder; New template saves a workflow as a team template; loading, empty
// and error states with Try again. ADM-1448 D3: the built-in (public) templates were removed, so the first tab is the
// camera examples gallery (WfExamplesGallery, the Workflows list's own), searched by the same box.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, RouterLinkStub } from '@vue/test-utils'
import { nextTick } from 'vue'
import source from './WorkflowTemplatesPage.vue?raw'

const api = vi.hoisted(() => ({
  getWorkflowTemplates: vi.fn(),
  getWorkflowApps: vi.fn(),
  createWorkflowGraphFromTemplate: vi.fn(),
  createWorkflowTemplate: vi.fn(),
  deleteWorkflowTemplate: vi.fn(() => Promise.resolve({ data: null })),
  getWorkflowGraphs: vi.fn(),
  getWorkflowExamples: vi.fn(),
  getWorkflowExample: vi.fn(),
  copyWorkflowExample: vi.fn(),
}))
const push = vi.hoisted(() => vi.fn())
const replace = vi.hoisted(() => vi.fn())
const route = vi.hoisted(() => ({ query: {} }))
const notifyMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
const confirmMock = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
vi.mock('@/services/api', () => ({ default: api }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push, replace }), useRoute: () => route }))
vi.mock('@/composables/useNotify', () => ({ notify: notifyMock }))
vi.mock('@/composables/useConfirm', () => ({ confirm: confirmMock }))
// The icon as a plain element naming its Iconify id, so a test can read which icon a card shows.
vi.mock('@iconify/vue', async () => {
  const { h } = await import('vue')
  return {
    Icon: { name: 'Icon', props: { icon: { type: String, default: '' } }, setup: (p) => () => h('i', { class: 'icon', 'data-icon': p.icon }) },
    // Every icon draws, except one the server named that neither the bundle nor /api/iconify has.
    iconLoaded: (name) => name !== 'simple-icons:nope',
    loadIcon: (name) => (name === 'simple-icons:nope' ? Promise.reject(new Error('missing')) : Promise.resolve({})),
  }
})

import WorkflowTemplatesPage from './WorkflowTemplatesPage.vue'

const tick = async () => { await flushPromises(); await nextTick(); await new Promise((r) => setTimeout(r, 0)); await nextTick() }

const APPS = [
  { key: 'connector.github', name: 'GitHub', icon: 'simple-icons:github', logo_url: null },
  { key: 'connector.slack', name: 'Slack', icon: 'simple-icons:slack', logo_url: null },
  { key: 'connector.gmail', name: 'Gmail', icon: 'simple-icons:gmail', logo_url: 'https://cdn.test/gmail.png' },
  { key: 'builtin.trigger', name: 'Triggers', icon: 'lucide:zap', logo_url: null },
  { key: 'service.notion', name: 'Notion', icon: 'simple-icons:notion', logo_url: null },
]
const TEMPLATES = [
  { key: 'triage', name: 'Issue triage', description: 'Sort new issues', requires: { connections: ['github'] },
    apps: ['builtin.trigger', 'connector.github', 'connector.slack', 'connector.gmail', 'service.notion'], used: 1234 },
  { key: 'digest', name: 'Daily digest', description: 'Summarise the day', requires: { vars: { topic: '' } }, apps: ['connector.gmail'], used: 1 },
  { key: 'blank', name: 'Webhook to table', description: '', requires: {}, apps: [], used: 0 },
]

let wrapper
function mountPage() {
  wrapper = mount(WorkflowTemplatesPage, { attachTo: document.body, global: { stubs: { RouterLink: RouterLinkStub } } })
  return wrapper
}
const cards = () => wrapper.findAll('button.wt-card')
const card = (name) => cards().find((c) => c.find('.wt-card__name').text() === name)

const EXAMPLES = [
  { key: 'restricted-area', name: 'Restricted area', description: 'Someone in a zone after hours.', group: 'Security',
    requires: { zone: 'Redraw the zone over your camera.' },
    workflows: [
      { role: 'frame', name: 'Restricted area - intrusion', steps: ['Each camera frame', 'Find objects', 'Raise event'] },
      { role: 'event', name: 'Intrusion - verify and alert', steps: ['Camera event', 'Data table'] },
    ] },
  { key: 'detect-and-draw', name: 'Detect and draw', description: 'Find objects and draw them.', group: 'Getting started',
    requires: {}, workflows: [{ role: 'frame', name: 'Detect and draw', steps: ['Each camera frame', 'Find objects'] }] },
]

beforeEach(() => {
  vi.clearAllMocks()
  // The template cards are the workspace's own (Team); the Examples tab has its own tests below.
  route.query = { tab: 'team' }
  api.getWorkflowTemplates.mockImplementation(() => Promise.resolve({ data: TEMPLATES }))
  api.getWorkflowExamples.mockResolvedValue({ data: { examples: EXAMPLES } })
  api.getWorkflowApps.mockResolvedValue({ data: { apps: APPS, starred: { apps: [], actions: [] } } })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

describe('Templates page — cards', () => {
  it('shows each template as a card: app icons from the apps list, +N after three, name, needs, Used N times', async () => {
    mountPage()
    await tick()
    expect(api.getWorkflowTemplates).toHaveBeenCalledWith({ scope: 'team' })
    expect(cards()).toHaveLength(3)
    const triage = card('Issue triage')
    const icons = triage.findAll('.wt-app:not(.wt-app--more) i.icon').map((i) => i.attributes('data-icon'))
    expect(icons).toEqual(['lucide:zap', 'simple-icons:github', 'simple-icons:slack'])
    expect(triage.findAll('.wt-app')).toHaveLength(4)
    const more = triage.find('.wt-app--more')
    expect(more.text()).toBe('+2')
    expect(more.attributes('title')).toBe('Gmail, Notion')
    expect(triage.find('.wt-apps').attributes('aria-label')).toBe('Apps: Triggers, GitHub, Slack, Gmail, Notion')
    expect(triage.text()).toContain('needs github')
    expect(triage.find('.wt-card__foot').text()).toBe(`Used ${new Intl.NumberFormat().format(1234)} times`)
    expect(triage.attributes('aria-label')).toBe('Create a workflow from Issue triage')

    const digest = card('Daily digest')
    expect(digest.find('.wt-app img').attributes()).toMatchObject({ src: 'https://cdn.test/gmail.png', alt: '', width: '20', height: '20' })
    expect(digest.find('.wt-app--more').exists()).toBe(false)
    expect(digest.find('.wt-card__foot').text()).toBe('Used 1 time')
    expect(digest.text()).toContain('1 setting')

    const blank = card('Webhook to table')
    expect(blank.find('.wt-apps').attributes('aria-label')).toBe('Uses only built-in steps')
    expect(blank.find('.wt-card__foot').text()).toBe('Used 0 times')
    expect(wrapper.find('h2').text()).toBe('Team templates3')
  })

  // ADM-1413 live check: every card showed generic cubes (builtin.<category> keys), and one an empty circle.
  it('draws a step category with its own icon and name, an unknown key with a named generic icon, and never an empty mark', async () => {
    api.getWorkflowTemplates.mockImplementation(() => Promise.resolve({ data: [
      { key: 'cats', name: 'Categories', description: '', requires: {}, apps: ['builtin.agent', 'builtin.data', 'builtin.mystery'], used: 0 },
      { key: 'broken', name: 'Broken icons', description: '', requires: {}, apps: ['connector.nope', 'connector.gmail'], used: 0 },
      { key: 'blank', name: 'Webhook to table', description: '', requires: {}, apps: [], used: 0 },
    ] }))
    api.getWorkflowApps.mockResolvedValue({ data: { apps: [...APPS, { key: 'connector.nope', name: 'Nope', icon: 'simple-icons:nope', logo_url: null }], starred: { apps: [], actions: [] } } })
    mountPage()
    await tick()
    const icons = (name) => card(name).findAll('.wt-app i.icon').map((i) => i.attributes('data-icon'))
    expect(icons('Categories')).toEqual(['lucide:bot', 'lucide:database', 'lucide:box'])
    expect(card('Categories').find('.wt-apps').attributes('aria-label')).toBe('Apps: AI, Data, Mystery')
    expect(icons('Broken icons')).toEqual(['lucide:box'])
    await card('Broken icons').find('.wt-app img').trigger('error')
    expect(icons('Broken icons')).toEqual(['lucide:box', 'simple-icons:gmail'])
    expect(icons('Webhook to table')).toEqual(['lucide:workflow'])
    for (const c of cards()) for (const a of c.findAll('.wt-app')) expect(a.find('i.icon, img').exists() || a.text().startsWith('+')).toBe(true)
  })

  it('every card\'s describedby points at elements that exist', async () => {
    mountPage()
    await tick()
    for (const c of cards()) {
      for (const id of c.attributes('aria-describedby').split(' ')) expect(document.getElementById(id), id).not.toBeNull()
    }
  })

  it('when the apps cannot be loaded the cards still show, with names from the app keys', async () => {
    api.getWorkflowApps.mockRejectedValueOnce(new Error('down'))
    mountPage()
    await tick()
    expect(cards()).toHaveLength(3)
    expect(wrapper.text()).toContain('The app names and icons could not be loaded.')
    expect(card('Daily digest').find('.wt-apps').attributes('aria-label')).toBe('Apps: Gmail')
    expect(card('Daily digest').find('.wt-app i.icon').attributes('data-icon')).toBe('lucide:box')
  })
})

describe('Templates page — search', () => {
  it('finds by an app name or by the template name, keeps it in the address, and says when nothing matches', async () => {
    mountPage()
    await tick()
    const input = wrapper.find('input[type="search"]')
    expect(input.attributes('placeholder')).toBe('Search by apps or name…')
    await input.setValue('slack')
    expect(cards().map((c) => c.find('.wt-card__name').text())).toEqual(['Issue triage'])
    expect(replace).toHaveBeenLastCalledWith({ query: { q: 'slack', tab: 'team' } })
    expect(wrapper.find('h2').text()).toBe('Team templates1 of 3')
    await input.setValue('gmail')
    expect(cards()).toHaveLength(2)
    await input.setValue('daily DIGEST')
    expect(cards().map((c) => c.find('.wt-card__name').text())).toEqual(['Daily digest'])
    await input.setValue('nothing-like-this')
    expect(wrapper.text()).toContain('No template matches “nothing-like-this”.')
    await wrapper.findAll('button').find((b) => b.text() === 'Clear the search').trigger('click')
    expect(cards()).toHaveLength(3)
  })

  it('starts with the search in the address', async () => {
    route.query = { q: 'notion', tab: 'team' }
    mountPage()
    await tick()
    expect(cards().map((c) => c.find('.wt-card__name').text())).toEqual(['Issue triage'])
  })
})

describe('Templates page — create from a template', () => {
  it('a card makes the workflow and opens it in the builder; a second click while it is made is ignored', async () => {
    let resolve
    api.createWorkflowGraphFromTemplate.mockImplementation(() => new Promise((r) => { resolve = r }))
    mountPage()
    await tick()
    await card('Daily digest').trigger('click')
    await card('Daily digest').trigger('click')
    expect(api.createWorkflowGraphFromTemplate).toHaveBeenCalledTimes(1)
    expect(api.createWorkflowGraphFromTemplate).toHaveBeenCalledWith('digest')
    expect(card('Daily digest').attributes('aria-busy')).toBe('true')
    expect(card('Daily digest').find('.wt-card__foot').text()).toBe('Creating…')
    expect(card('Issue triage').attributes('disabled')).toBeDefined()
    resolve({ data: { id: 'wf-9' } })
    await tick()
    expect(push).toHaveBeenCalledWith('/dashboard/workflow-builder/wf-9')
    expect(notifyMock.success).toHaveBeenCalledWith('Workflow created from template')
  })

  it('a refused create shows the server reason and opens nothing', async () => {
    api.createWorkflowGraphFromTemplate.mockRejectedValue({ response: { data: { error: 'This template cannot be created.' } } })
    mountPage()
    await tick()
    await card('Issue triage').trigger('click')
    await tick()
    expect(notifyMock.error).toHaveBeenCalledWith('This template cannot be created.')
    expect(push).not.toHaveBeenCalled()
    expect(card('Issue triage').attributes('disabled')).toBeUndefined()
  })
})

describe('Templates page — states', () => {
  it('shows loading, then the cards', async () => {
    let resolve
    api.getWorkflowTemplates.mockImplementationOnce(() => new Promise((r) => { resolve = r }))
    mountPage()
    await nextTick()
    expect(wrapper.find('[role="status"]').text()).toBe('Loading templates…')
    resolve({ data: TEMPLATES })
    await tick()
    expect(cards()).toHaveLength(3)
  })

  it('a failed load says so with Try again, never "no templates"', async () => {
    api.getWorkflowTemplates.mockRejectedValueOnce({ response: { status: 500, data: { error: 'Templates are unavailable.' } } })
    mountPage()
    await tick()
    const alert = wrapper.find('[role="alert"]')
    expect(alert.text()).toContain('Templates are unavailable.')
    expect(wrapper.text()).not.toContain('No templates are available yet.')
    await alert.find('button').trigger('click')
    await tick()
    expect(cards()).toHaveLength(3)
  })

  it('an answer that is not a list is an error too', async () => {
    api.getWorkflowTemplates.mockResolvedValueOnce({ data: { detail: 'odd' } })
    mountPage()
    await tick()
    expect(wrapper.find('[role="alert"]').text()).toContain('Could not read the templates.')
  })
})

describe('Templates page — Team templates and New template', () => {
  // The server's team item (backend team_templates.py): key `team:<uuid>`, `can_delete` for the creator or an admin.
  const TEAM = [{ id: 't-1', key: 'team:t-1', name: 'Our intake', description: 'Ours', requires: {}, apps: ['connector.slack'], used: 4,
    created_by: { id: '00000000-0000-4000-8000-000000000003', name: 'Sam Lee' }, created_at: '2026-12-01T10:00:00Z', can_delete: true }]

  it('shows Delete only on a team template the server says this person may delete', async () => {
    route.query = { tab: 'team' }
    api.getWorkflowTemplates.mockResolvedValue({ data: [{ ...TEAM[0], can_delete: false }] })
    mountPage()
    await tick()
    expect(wrapper.find('[aria-label="Delete template Our intake"]').exists()).toBe(false)
  })

  it('the tabs follow the tabs pattern; Team loads ?scope=team once and shows the creator and Delete', async () => {
    route.query = {}
    api.getWorkflowTemplates.mockImplementation(() => Promise.resolve({ data: TEAM }))
    mountPage()
    await tick()
    expect(api.getWorkflowTemplates).not.toHaveBeenCalled()
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map((x) => x.text())).toEqual(['Examples', 'Team templates'])
    expect(tabs[0].attributes()).toMatchObject({ 'aria-selected': 'true', tabindex: '0' })
    expect(tabs[1].attributes()).toMatchObject({ 'aria-selected': 'false', tabindex: '-1' })
    expect(wrapper.find('[aria-label^="Delete template"]').exists()).toBe(false)

    await wrapper.find('[role="tablist"]').trigger('keydown', { key: 'ArrowRight' })
    await tick()
    expect(api.getWorkflowTemplates).toHaveBeenLastCalledWith({ scope: 'team' })
    expect(document.activeElement).toBe(tabs[1].element)
    expect(wrapper.find('[role="tabpanel"]').attributes('aria-labelledby')).toBe('wt-tab-team')
    expect(replace).toHaveBeenLastCalledWith({ query: { q: undefined, tab: 'team' } })
    expect(cards().map((c) => c.find('.wt-card__name').text())).toEqual(['Our intake'])
    expect(card('Our intake').find('.wt-by').text()).toBe('by Sam Lee')

    await tabs[0].trigger('click')
    await tabs[1].trigger('click')
    await tick()
    expect(api.getWorkflowTemplates.mock.calls.filter(([p]) => p?.scope === 'team')).toHaveLength(1)
  })

  it('deletes a team template only after the app confirm', async () => {
    route.query = { tab: 'team' }
    api.getWorkflowTemplates.mockResolvedValue({ data: TEAM })
    mountPage()
    await tick()
    confirmMock.mockResolvedValueOnce(false)
    await wrapper.find('[aria-label="Delete template Our intake"]').trigger('click')
    await tick()
    expect(api.deleteWorkflowTemplate).not.toHaveBeenCalled()
    await wrapper.find('[aria-label="Delete template Our intake"]').trigger('click')
    await tick()
    expect(confirmMock.mock.calls.at(-1)[0]).toMatchObject({ title: 'Delete template?', danger: true })
    expect(api.deleteWorkflowTemplate).toHaveBeenCalledWith('t-1')
    expect(wrapper.text()).toContain('Your team has no templates yet.')
  })

  it('a refused delete tells why and keeps the card', async () => {
    route.query = { tab: 'team' }
    api.getWorkflowTemplates.mockResolvedValue({ data: TEAM })
    api.deleteWorkflowTemplate.mockRejectedValueOnce({ response: { status: 403, data: { error: 'Only its creator or an admin can delete it.' } } })
    mountPage()
    await tick()
    await wrapper.find('[aria-label="Delete template Our intake"]').trigger('click')
    await tick()
    expect(notifyMock.error).toHaveBeenCalledWith('Only its creator or an admin can delete it.')
    expect(cards()).toHaveLength(1)
  })

  it('New template saves a chosen workflow as a team template and shows the Team tab', async () => {
    api.getWorkflowGraphs.mockResolvedValue({ data: [{ id: 'wf-a', name: 'Lead intake', description: 'From the form' }, { id: 'wf-b', name: 'Other' }] })
    api.createWorkflowTemplate.mockResolvedValue({ data: { ...TEAM[0], id: 't-2', name: 'Lead intake' } })
    route.query = {}
    mountPage()
    await tick()
    await wrapper.findAll('button').find((b) => b.text() === 'New template').trigger('click')
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenCalledWith()
    const dialog = document.body.querySelector('[role="dialog"]')
    const select = dialog.querySelector('#wt-new-workflow')
    expect([...select.options].map((o) => o.textContent)).toEqual(['Choose a workflow…', 'Lead intake', 'Other'])
    const save = [...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save template')
    expect(save.disabled).toBe(true)
    select.value = 'wf-a'
    select.dispatchEvent(new Event('change'))
    await tick()
    expect(dialog.querySelector('#wt-new-name').value).toBe('Lead intake')
    expect(dialog.querySelector('#wt-new-desc').value).toBe('From the form')
    api.getWorkflowTemplates.mockImplementation(() => Promise.resolve({ data: [{ ...TEAM[0], id: 't-2', name: 'Lead intake' }] }))
    dialog.querySelector('#wt-new-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await tick()
    expect(api.createWorkflowTemplate).toHaveBeenCalledWith({ workflow: 'wf-a', name: 'Lead intake', description: 'From the form' })
    expect(notifyMock.success).toHaveBeenCalledWith('Template saved')
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(wrapper.find('[role="tab"][aria-selected="true"]').text()).toBe('Team templates')
    expect(cards().map((c) => c.find('.wt-card__name').text())).toEqual(['Lead intake'])
  })

  it('a refused save keeps the dialog open and shows the server reason', async () => {
    api.getWorkflowGraphs.mockResolvedValue({ data: [{ id: 'wf-a', name: 'Lead intake' }] })
    api.createWorkflowTemplate.mockRejectedValue({ response: { status: 409, data: { error: 'A template with this name exists.' } } })
    mountPage()
    await tick()
    await wrapper.findAll('button').find((b) => b.text() === 'New template').trigger('click')
    await tick()
    const dialog = document.body.querySelector('[role="dialog"]')
    const select = dialog.querySelector('#wt-new-workflow')
    select.value = 'wf-a'
    select.dispatchEvent(new Event('change'))
    await tick()
    dialog.querySelector('#wt-new-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await tick()
    expect(notifyMock.error).toHaveBeenCalledWith('A template with this name exists.')
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
  })
})

describe('Templates page — Examples tab (ADM-1448 D3)', () => {
  const exampleNames = () => wrapper.findAll('.wfx-card__name').map((n) => n.text())
  const button = (label) => wrapper.findAll('button').find((b) => (b.attributes('aria-label') || b.text()) === label)

  it('is the first tab and the default: the camera examples gallery, no template list read', async () => {
    route.query = {}
    mountPage()
    await tick()
    expect(wrapper.find('[role="tab"][aria-selected="true"]').text()).toBe('Examples')
    expect(wrapper.find('[role="tabpanel"]').attributes('aria-labelledby')).toBe('wt-tab-examples')
    expect(api.getWorkflowExamples).toHaveBeenCalledTimes(1)
    expect(api.getWorkflowTemplates).not.toHaveBeenCalled()
    expect(exampleNames()).toEqual(['Detect and draw', 'Restricted area'])
    expect(wrapper.find('input[type="search"]').attributes('placeholder')).toBe('Search by name or step…')
    // The gallery is here now: no link away to the Workflows list's dialog, and never an empty "Public" list.
    expect(wrapper.findAllComponents(RouterLinkStub).filter((l) => l.text().includes('Start from an example'))).toHaveLength(0)
    expect(wrapper.text()).not.toContain('No templates are available yet.')
  })

  it('an old ?tab=public link opens the Examples tab', async () => {
    route.query = { tab: 'public' }
    mountPage()
    await tick()
    expect(wrapper.find('[role="tab"][aria-selected="true"]').text()).toBe('Examples')
  })

  it('the search box narrows the examples by name or step, and says when nothing matches', async () => {
    route.query = {}
    mountPage()
    await tick()
    const input = wrapper.find('input[type="search"]')
    await input.setValue('raise event')
    expect(exampleNames()).toEqual(['Restricted area'])
    expect(replace).toHaveBeenLastCalledWith({ query: { q: 'raise event', tab: undefined } })
    await input.setValue('nothing-like-this')
    expect(wrapper.text()).toContain('No example matches “nothing-like-this”.')
    await button('Clear the search').trigger('click')
    expect(exampleNames()).toHaveLength(2)
  })

  it('Use this example copies it and opens the frame workflow (its role), with the notification', async () => {
    route.query = {}
    // The server's rows in any order: the one with role "frame" opens.
    api.copyWorkflowExample.mockResolvedValueOnce({ data: { workflows: [
      { id: 'ev-1', name: 'Intrusion - verify and alert', role: 'event' },
      { id: 'fr-1', name: 'Restricted area - intrusion', role: 'frame' },
    ], requires: {} } })
    mountPage()
    await tick()
    await button('Use the example Restricted area').trigger('click')
    await tick()
    expect(api.copyWorkflowExample).toHaveBeenCalledWith('restricted-area', {})
    expect(push).toHaveBeenCalledWith('/dashboard/workflow-builder/fr-1')
    expect(notifyMock.success.mock.calls[0][0]).toContain('“Restricted area - intrusion” is open now')
  })

  it('Preview names the panel with the example and moves focus to All examples', async () => {
    route.query = {}
    api.getWorkflowExample.mockResolvedValueOnce({ data: { example: { ...EXAMPLES[1], workflows: [{ ...EXAMPLES[1].workflows[0], graph: { nodes: [], edges: [] }, to_set: [] }] } } })
    mountPage()
    await tick()
    await button('Preview Detect and draw').trigger('click')
    await tick()
    expect(api.getWorkflowExample).toHaveBeenCalledWith('detect-and-draw')
    expect(wrapper.find('[role="tabpanel"] h2').text()).toBe('Detect and draw')
    expect(document.activeElement?.textContent.trim()).toBe('All examples')
    await button('All examples').trigger('click')
    expect(wrapper.find('[role="tabpanel"] h2').text()).toBe('Examples')
    expect(exampleNames()).toHaveLength(2)
  })

  it('a role that cannot make workflows sees the server sentence and nothing opens', async () => {
    route.query = {}
    const said = 'Your role in this workspace cannot make workflows. Ask an owner or an editor to copy the example, or to give you the editor role.'
    api.copyWorkflowExample.mockRejectedValueOnce({ response: { status: 403, data: { error: said, code: 'forbidden_role' } } })
    mountPage()
    await tick()
    await button('Use the example Detect and draw').trigger('click')
    await tick()
    expect(wrapper.find('.wfx-error').text()).toBe(said)
    expect(push).not.toHaveBeenCalled()
  })
})

describe('Templates page — look', () => {
  it('uses theme tokens only, links back to the workflows, and has no glyph icons', () => {
    const hexes = (source.match(/#[0-9a-fA-F]{3,8}\b/g) || []).filter((h) => h.toLowerCase() !== '#fff')
    expect(hexes).toEqual([])
    expect(source).not.toMatch(/\b(?:bg|text|border)-(?:slate|gray|amber|emerald|rose|red|indigo|white)\b/)
    expect(source).toMatch(/prefers-reduced-motion/)
    const template = source.slice(0, source.indexOf('<script'))
    expect(template).not.toMatch(/[×←→↻]/)
  })

  it('links back to the Workflows page', async () => {
    mountPage()
    await tick()
    expect(wrapper.findComponent(RouterLinkStub).props('to')).toEqual({ name: 'dashboard-workflow-builder' })
  })
})
