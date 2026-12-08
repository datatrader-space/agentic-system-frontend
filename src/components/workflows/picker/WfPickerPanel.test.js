// @vitest-environment jsdom
// The apps picker's content (ADM-1413, plan §3): sections, the search card with Show more, an app's page, stars,
// trigger mode, the quick strip, what each kind of item emits, the MCP agent step, the frame rule, keys and a failed
// load with Try again.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref, shallowRef, nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { FIXTURE_MCP_SERVER, GMAIL_SERVICE, RAW_APPS } from '@/test/wfAppsFixture'
// The agent is named by its UUID (ADM-1452); the fixture names its services and MCP server by theirs.
const AGENT = '00000000-0000-4000-8000-000000000001'

vi.mock('@/services/api', () => ({ default: {} }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@/composables/useNotify', () => ({ notify, default: notify }))
const connectApp = vi.hoisted(() => vi.fn())
vi.mock('./wfAppConnect', async (orig) => ({ ...(await orig()), connectApp }))

const { default: WfPickerPanel } = await import('./WfPickerPanel.vue')

beforeEach(() => { vi.clearAllMocks() })

function makeCatalog({ error = '', starred = { apps: [], actions: [] } } = {}) {
  const cat = {
    apps: shallowRef(RAW_APPS), starred: shallowRef(starred), tools: shallowRef([]), mcp: shallowRef({ enabled: false, servers: [] }),
    error: ref(error), loading: ref(false), load: vi.fn().mockResolvedValue(true), reload: vi.fn().mockResolvedValue(true),
  }
  cat.setStar = vi.fn(async (app, tool, on) => {
    const k = tool ? 'actions' : 'apps'
    const id = tool || app
    const rest = cat.starred.value[k].filter((x) => x !== id)
    cat.starred.value = { ...cat.starred.value, [k]: on ? [...rest, id] : rest }
  })
  return cat
}
function panel(props = {}) {
  const catalog = props.catalog || makeCatalog()
  const w = mount(WfPickerPanel, {
    attachTo: document.body,
    props: { ctx: { mode: 'free' }, catalog, agents: [{ id: AGENT, name: 'Fixture agent' }], ...props },
    global: { stubs: { Icon: true, RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
  })
  return { w, catalog }
}
const rowLabels = (w) => w.findAll('.wfp-row__label').map((x) => x.text())
const rowBtn = (w, label) => w.findAll('.wfp-row__main').find((b) => b.find('.wfp-row__label').text() === label)
async function type(w, text) {
  await w.find('input[type="search"]').setValue(text)
  await flushPromises()
}

describe('sections', () => {
  it('opens on All: every app A to Z with its connection badge and star, then the built-in steps; the builder\'s tabs run down the left', () => {
    const { w } = panel()
    expect(w.findAll('[role="tab"]').map((t) => t.text())).toEqual(['Starred', 'All', 'Apps', 'AI', 'Actions', 'Logic', 'Media', 'Vision', 'Data', 'Tools', 'MCP'])
    expect(w.find('[role="tablist"]').attributes('aria-orientation')).toBe('vertical')
    expect(w.find('[role="tab"][aria-selected="true"]').text()).toBe('All')
    expect(rowLabels(w).slice(0, 4)).toEqual(['Fixture MCP', 'GitHub', 'Gmail', 'Web'])
    expect(rowLabels(w)).toContain('Router')
    const gmail = rowBtn(w, 'Gmail')
    expect(gmail.find('.wfp-badge').text()).toBe('Connect')
    expect(rowBtn(w, 'GitHub').find('.wfp-badge').text()).toBe('Connected')
    expect(w.findAll('.wfp-star').map((b) => b.attributes('aria-label'))).toContain('Star Gmail')
    expect(w.find('input[type="search"]').attributes('placeholder')).toBe('Search all apps or actions…')
  })

  it('Apps, Tools and MCP list their apps; AI and each category tab its steps; Condition and For-each are never offered', async () => {
    const { w } = panel()
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Apps').trigger('click')
    expect(rowLabels(w)).toEqual(['Fixture MCP', 'GitHub', 'Gmail', 'Web'])
    expect(rowBtn(w, 'Gmail').find('.wfp-badge').text()).toBe('Connect')
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Tools').trigger('click')
    expect(rowLabels(w)).toEqual(['Web'])
    await w.findAll('[role="tab"]').find((t) => t.text() === 'MCP').trigger('click')
    expect(rowLabels(w)).toEqual(['Fixture MCP'])
    await w.findAll('[role="tab"]').find((t) => t.text() === 'AI').trigger('click')
    expect(rowLabels(w)).toEqual(['Model call', 'Run agent', 'Coding agent', 'Video agent', 'Training Data agent',
      'Generate media', 'Find objects'])
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Logic').trigger('click')
    expect(rowLabels(w)).toContain('Router')
    expect(rowLabels(w)).toContain('Iterator')
    expect(rowLabels(w)).not.toContain('Condition')
    expect(rowLabels(w)).not.toContain('For-each')
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Data').trigger('click')
    expect(rowLabels(w)).toContain('Set variable')
  })

  it('Starred holds the starred apps and actions; starring calls the server and shows at once', async () => {
    const { w, catalog } = panel()
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Starred').trigger('click')
    expect(w.text()).toContain('Star an app or an action')
    await w.findAll('[role="tab"]').find((t) => t.text() === 'All').trigger('click')
    await w.findAll('.wfp-star').find((b) => b.attributes('aria-label') === 'Star Gmail').trigger('click')
    expect(catalog.setStar).toHaveBeenCalledWith('connector.gmail', '', true)
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Starred').trigger('click')
    expect(rowLabels(w)).toEqual(['Gmail'])
    const star = w.find('.wfp-star')
    expect(star.attributes('aria-pressed')).toBe('true')
    await star.trigger('click')
    expect(catalog.setStar).toHaveBeenLastCalledWith('connector.gmail', '', false)
  })

  it('a refused star is told', async () => {
    const { w, catalog } = panel()
    catalog.setStar.mockRejectedValueOnce(new Error('The star was not saved. Try again.'))
    await w.findAll('.wfp-star')[0].trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('The star was not saved. Try again.')
  })

  it('Recent shows on All apps, newest first', () => {
    const { w } = panel({ recentIds: ['node:logic.delay', 'tool:GMAIL_SEND', 'gone'] })
    expect(w.findAll('.wfp-group')[0].text()).toBe('Recent')
    expect(rowLabels(w).slice(0, 2)).toEqual(['Delay', 'Send an email'])
  })
})

describe('search', () => {
  it('the best app is a card with its first 3 matching actions and Show more, then other apps, then built-in steps', async () => {
    const { w } = panel()
    await type(w, 'issue')
    const card = w.find('.wfp-card')
    expect(card.find('.wfp-row__label').text()).toBe('GitHub')
    expect(card.findAll('.wfp-card__actions .wfp-row__label').map((x) => x.text())).toEqual(['Create an issue', 'List issues', 'Close an issue'])
    const more = card.find('.wfp-card__more')
    expect(more.text()).toBe('Show more (4)')
    await more.trigger('click')
    await flushPromises()
    // Show more opens the app's page on the same search: every matching action, grouped.
    expect(w.find('.wfp-app__name').text()).toBe('GitHub')
    expect(w.find('.wfp-app input[type="search"]').element.value).toBe('issue')
    expect(rowLabels(w)).toEqual(['Create an issue', 'List issues', 'Close an issue', 'Lock an issue'])
  })

  it('other matching apps follow the card, and matching built-in steps after them', async () => {
    const { w } = panel()
    await type(w, 'github')
    expect(w.find('.wfp-card .wfp-row__label').text()).toBe('GitHub')
    expect(w.findAll('.wfp-group').map((g) => g.text())).toEqual(['More apps'])
    await type(w, 'router')
    expect(w.findAll('.wfp-group').map((g) => g.text())).toEqual(['Built-in steps'])
    expect(rowLabels(w)).toContain('Router')
    await type(w, 'zzqq')
    expect(w.find('.wfp-empty').text()).toContain('Nothing matches “zzqq”.')
  })

  it('Enter in the search adds the first match; Down goes to the rows, Up comes back', async () => {
    const { w } = panel()
    await type(w, 'issue')
    await w.find('input[type="search"]').trigger('keydown', { key: 'Enter' })
    expect(w.emitted('choose')[0][0].item).toMatchObject({ kind: 'tool', toolName: 'GITHUB_CREATE_ISSUE', label: 'Create an issue' })
    const input = w.find('input[type="search"]')
    input.element.focus()
    await input.trigger('keydown', { key: 'ArrowDown' })
    const rows = w.findAll('[data-pick-row]')
    expect(document.activeElement).toBe(rows[0].element)
    await rows[0].trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rows[1].element)
    await rows[1].trigger('keydown', { key: 'End' })
    expect(document.activeElement).toBe(rows.at(-1).element)
    await rows.at(-1).trigger('keydown', { key: 'Home' })
    await rows[0].trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(input.element)
    w.unmount()
  })
})

describe('an app page', () => {
  async function open(w, name) {
    await rowBtn(w, name).trigger('click')
    await flushPromises()
  }

  it('shows Back, the header, a search, every action grouped by section with its own star; a destructive one is a plain step, a switched-off one is disabled', async () => {
    const { w, catalog } = panel()
    await open(w, 'GitHub')
    expect(w.find('.wfp-app__name').text()).toBe('GitHub')
    expect(w.find('.wfp-app__meta').text()).toContain('Connected')
    expect(w.findAll('.wfp-group').map((g) => g.text())).toEqual(['Repositories', 'Issues'])
    // Owner, 2026-12-03: every step runs on the workflow's authorization, so no row says it asks for approval.
    const del = rowBtn(w, 'Delete a repository')
    expect(del.attributes('aria-disabled')).toBeUndefined()
    expect(del.text()).not.toContain('approval')
    await del.trigger('click')
    expect(w.emitted('choose')[0][0].item).toMatchObject({ kind: 'tool', toolName: 'GITHUB_DELETE_REPO' })
    expect(rowBtn(w, 'Lock an issue').text()).toContain('Switched off on the Tools page')
    await w.find('.wfp-app input[type="search"]').setValue('list')
    expect(rowLabels(w)).toEqual(['List repositories', 'List issues'])
    await w.findAll('.wfp-star').find((b) => b.attributes('aria-label') === 'Star List issues').trigger('click')
    expect(catalog.setStar).toHaveBeenCalledWith('connector.github', 'GITHUB_LIST_ISSUES', true)
    await w.findAll('.wfp-star').find((b) => b.attributes('aria-label') === 'Star GitHub').trigger('click')
    expect(catalog.setStar).toHaveBeenLastCalledWith('connector.github', '', true)
    await rowBtn(w, 'List issues').trigger('click')
    expect(w.emitted('choose')[1][0].item).toMatchObject({ kind: 'tool', toolName: 'GITHUB_LIST_ISSUES' })
  })

  it('Back and Escape return to the list', async () => {
    const { w } = panel()
    await open(w, 'GitHub')
    await w.findAll('button').find((b) => b.text() === 'Back').trigger('click')
    expect(w.find('.wfp-app').exists()).toBe(false)
    await open(w, 'GitHub')
    await w.find('.wfp-app input[type="search"]').trigger('keydown', { key: 'Escape' })
    expect(w.find('.wfp-app').exists()).toBe(false)
  })

  it('an app that is not connected offers Connect, through the existing sign-in, then reads the apps again', async () => {
    connectApp.mockResolvedValueOnce({ ok: true })
    const { w, catalog } = panel()
    await open(w, 'Gmail')
    expect(w.find('.wfp-app__meta').text()).toContain('Not connected')
    await w.findAll('button').find((b) => b.text() === 'Connect').trigger('click')
    await flushPromises()
    expect(connectApp).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ key: 'connector.gmail', connect: { service: 'aadml://service/connector.gmail', service_id: GMAIL_SERVICE, auth: 'oauth' } }))
    expect(catalog.reload).toHaveBeenCalled()
    expect(notify.success).toHaveBeenCalledWith('Gmail is connected.')
    connectApp.mockResolvedValueOnce({ ok: false, error: 'Could not start the Gmail sign-in.' })
    await w.findAll('button').find((b) => b.text() === 'Connect').trigger('click')
    await flushPromises()
    expect(w.find('.wfp-app [role="alert"]').text()).toContain('Could not start the Gmail sign-in.')
    expect(w.find('.wfp-app [role="alert"] a').attributes('href')).toBe('/dashboard/connectors')
  })

  it('a key app links to the Connectors page instead of Connect; an app with nothing to connect shows neither', async () => {
    const withAuth = (auth) => {
      const catalog = makeCatalog()
      catalog.apps.value = RAW_APPS.map((a) => (a?.key === 'connector.gmail' ? { ...a, connect: { ...a.connect, auth } } : a))
      return catalog
    }
    const inPage = (w, sel, text) => [...w.element.querySelectorAll(`.wfp-app ${sel}`)].filter((x) => x.textContent.trim() === text)
    const key = panel({ catalog: withAuth('key') })
    await open(key.w, 'Gmail')
    expect(inPage(key.w, 'button', 'Connect')).toEqual([])
    expect(inPage(key.w, 'a', 'Add a key').map((a) => a.getAttribute('href'))).toEqual(['/dashboard/connectors'])
    key.w.unmount()
    const none = panel({ catalog: withAuth('none') })
    await open(none.w, 'Gmail')
    expect(inPage(none.w, 'button', 'Connect')).toEqual([])
    expect(inPage(none.w, 'a', 'Add a key')).toEqual([])
    none.w.unmount()
  })

  it('an MCP action asks for the agent first, then adds an MCP tool step with the full tool name', async () => {
    const { w } = panel()
    await open(w, 'Fixture MCP')
    expect(rowLabels(w)[0]).toBe('Fixture MCP: the whole server')
    await rowBtn(w, 'Read fixture').trigger('click')
    await nextTick()
    const add = w.findAll('button').find((b) => b.text() === 'Add MCP tool step')
    expect(add.attributes('disabled')).toBeDefined()
    await w.find('select').setValue(AGENT)
    await add.trigger('click')
    expect(w.emitted('choose')[0][0]).toMatchObject({
      item: { kind: 'mcp-tool', serverId: FIXTURE_MCP_SERVER, toolName: 'MCP_FIXTURE_FIXTURE_READ', label: 'Read fixture' }, agent: { id: AGENT, name: 'Fixture agent' },
    })
  })

  it('the whole MCP server is an agent step item', async () => {
    const { w } = panel()
    await open(w, 'Fixture MCP')
    await rowBtn(w, 'Fixture MCP: the whole server').trigger('click')
    expect(w.emitted('choose')[0][0].item).toMatchObject({ kind: 'mcp-server', serverId: FIXTURE_MCP_SERVER })
  })
})

describe('quick steps', () => {
  it('a strip of round buttons, named by tooltip and aria-label, in the plan\'s order; each adds its step', async () => {
    const { w } = panel()
    const btns = w.findAll('.wfp-quick__btn')
    expect(btns.map((b) => b.attributes('data-tip'))).toEqual(['Router', 'Iterator', 'Array aggregator', 'Text aggregator', 'Set variable', 'Model call', 'HTTP request', 'Webhook response', 'Delay'])
    expect(btns[0].attributes('aria-label')).toBe('Add Router')
    await btns[1].trigger('click')
    expect(w.emitted('choose')[0][0].item).toMatchObject({ kind: 'node', nodeType: 'logic.iterator' })
  })
})

describe('trigger mode', () => {
  it('the first step has the same window: the tabs down the left, and All leads with the triggers and each app\'s events', async () => {
    const { w } = panel({ ctx: { mode: 'free', firstStep: true } })
    expect(w.findAll('[role="tab"]').map((t) => t.text())).toEqual(['Starred', 'All', 'Apps', 'AI', 'Actions', 'Logic', 'Media', 'Vision', 'Data', 'Tools', 'MCP'])
    expect(w.find('[role="tab"][aria-selected="true"]').text()).toBe('All')
    expect(w.find('.wfp-quick').exists()).toBe(true)
    expect(w.find('.wfp-heading').text()).toBe('Start with a trigger')
    const groups = w.findAll('.wfp-group').map((g) => g.text())
    expect(groups.slice(0, 2)).toEqual(['Triggers', 'Gmail events'])
    expect(groups.filter((g) => g === 'Triggers')).toHaveLength(1)
    expect(rowLabels(w).slice(0, 3)).toEqual(expect.arrayContaining(['Manual trigger', 'Schedule', 'Webhook']))
    await rowBtn(w, 'New email').trigger('click')
    expect(w.emitted('choose')[0][0].item).toMatchObject({ nodeType: 'trigger.connector', data: { provider: 'google', event_type: 'gmail.new_message' } })
    // Any other tab is there too: a workflow may start with a step and get its trigger later.
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Apps').trigger('click')
    expect(rowLabels(w)).toEqual(['Fixture MCP', 'GitHub', 'Gmail', 'Web'])
  })
})

describe('frame workflows and errors', () => {
  it('names what can follow a frame and lists the rest disabled with the reason (ADM-1351)', async () => {
    const { w } = panel({ frame: true })
    expect(w.find('[role="note"]').text()).toContain('This workflow starts on each camera frame, so only these steps can follow it:')
    await w.findAll('[role="tab"]').find((t) => t.text() === 'AI').trigger('click')
    expect(rowBtn(w, 'Run agent').attributes('aria-disabled')).toBe('true')
    expect(rowBtn(w, 'Run agent').text()).toContain('A stream cannot run this step on a camera frame.')
    expect(rowBtn(w, 'Find objects').attributes('aria-disabled')).toBeUndefined()
  })

  it('says why the catalog did not load, and tries again (F11)', async () => {
    const catalog = makeCatalog({ error: 'Could not load the apps (error 503).' })
    const { w } = panel({ catalog })
    expect(w.find('[role="alert"]').text()).toContain('Could not load the apps (error 503).')
    await w.findAll('button').find((b) => b.text() === 'Try again').trigger('click')
    expect(catalog.load).toHaveBeenCalledTimes(1)
  })
})

describe('an AI Agent\'s Tools + (ADM-1471, ctx.mode "attach")', () => {
  const attach = { mode: 'attach', target: { nodeId: 'agent', port: 'ai_tool' } }
  it('opens on the apps; an MCP action is the agent\'s tool at once (the AI Agent is its agent)', async () => {
    const { w } = panel({ ctx: attach })
    expect(w.find('[role="tab"][aria-selected="true"]').text()).toBe('Apps')
    await w.findAll('.wfp-row__main').find((b) => b.find('.wfp-row__label').text() === 'Fixture MCP').trigger('click')
    await flushPromises()
    await rowBtn(w, 'Read fixture').trigger('click')
    expect(w.findAll('button').some((b) => b.text() === 'Add MCP tool step')).toBe(false)
    expect(w.emitted('choose')[0][0]).toEqual({ item: expect.objectContaining({ kind: 'mcp-tool', serverId: FIXTURE_MCP_SERVER, toolName: 'MCP_FIXTURE_FIXTURE_READ' }) })
  })
  it('"Give the agent" leads the list: a knowledge base, a database and an MCP server, each added as a resource tool', async () => {
    const { w } = panel({ ctx: attach })
    expect(w.findAll('.wfp-group')[0].text()).toBe('Give the agent')
    expect(rowLabels(w).slice(0, 3)).toEqual(['Knowledge base', 'Database', 'MCP server'])
    await rowBtn(w, 'Database').trigger('click')
    expect(w.emitted('choose')[0][0]).toEqual({ item: expect.objectContaining({ id: 'aitool:database', kind: 'ai-tool', toolType: 'database' }) })
    // a search keeps the ones that match, first; Enter adds the first
    await type(w, 'knowledge')
    expect(rowLabels(w)[0]).toBe('Knowledge base')
    await w.find('input[type="search"]').trigger('keydown', { key: 'Enter' })
    expect(w.emitted('choose')[1][0].item).toMatchObject({ kind: 'ai-tool', toolType: 'kb' })
    // not on a tab of built-in steps, and never outside the agent's Tools +
    await type(w, '')
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Logic').trigger('click')
    expect(rowLabels(w)).not.toContain('Knowledge base')
    expect(rowLabels(panel().w)).not.toContain('Knowledge base')
  })
  it("an MCP app's whole-server row gives the agent that server, every tool", async () => {
    const { w } = panel({ ctx: attach })
    await rowBtn(w, 'Fixture MCP').trigger('click')
    await flushPromises()
    await rowBtn(w, 'Fixture MCP: the whole server').trigger('click')
    expect(notify.error).not.toHaveBeenCalled()
    expect(w.emitted('choose')[0][0]).toEqual({ item: expect.objectContaining({ kind: 'mcp-server', serverId: FIXTURE_MCP_SERVER, serverName: 'Fixture MCP' }) })
  })
  it('a step that is not a tool is refused in words, never added', async () => {
    const { w } = panel({ ctx: attach })
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Logic').trigger('click')
    await rowBtn(w, 'Router').trigger('click')
    expect(w.emitted('choose')).toBeUndefined()
    expect(notify.error).toHaveBeenCalledWith(expect.stringContaining("An agent's tool is an app's action"))
  })
})
