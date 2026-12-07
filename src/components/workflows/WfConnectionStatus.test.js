// @vitest-environment jsdom
// An app step's connection on its settings, card and the missing-inputs dialog (ADM-1471 C): "connected as", Connect in
// a popup and the status read again, Reconnect, a key app's link, nothing for an app with nothing to connect.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({ getWorkflowConnections: vi.fn(), startOAuth: vi.fn(), getOAuthStatus: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api, clearApiCache: () => {} }))
const runOAuthPopup = vi.hoisted(() => vi.fn())
vi.mock('@/composables/useOAuthPopup', () => ({ runOAuthPopup }))

const C = await import('./wfConnections')
const { default: WfConnectionStatus } = await import('./WfConnectionStatus.vue')
const { default: WfConnectionMark } = await import('./WfConnectionMark.vue')
const { default: WfMissingInputs } = await import('./WfMissingInputs.vue')

const JIRA = { key: 'remote.7', name: 'Jira', kind: 'service' }
const status = (state, over = {}) => ({
  app: JIRA, state, connected: state === 'connected', account: state === 'connected' ? 'Sajid' : null,
  connect: { service_id: 7, auth: 'oauth' },
  message: { connected: 'Jira: connected as Sajid.', not_connected: 'Jira is not connected. Connect it to use it in this workflow.', reconnect: 'Reconnect Jira: its sign-in expired or was revoked, so its steps cannot run.' }[state] || '',
  ...over,
})
let server
let popupResult

beforeEach(() => {
  server = { JIRA_GET_ISSUE: status('not_connected') }
  popupResult = { ok: true }
  api.getWorkflowConnections.mockImplementation(async (graph, refs) => ({ data: { refs: Object.fromEntries(refs.filter((r) => server[r]).map((r) => [r, server[r]])) } }))
  api.startOAuth.mockResolvedValue({ data: { redirect_url: 'https://jira.example.test/authorize' } })
  api.getOAuthStatus.mockResolvedValue({ data: { connected: true } })
  // The popup: it opens, the person signs in (the server now says connected), the popup answers.
  runOAuthPopup.mockImplementation(async (getUrl) => {
    await getUrl()
    if (popupResult.ok) server.JIRA_GET_ISSUE = status('connected')
    return popupResult
  })
  C.setConnectionsGraph('42')
})
afterEach(() => { C.resetConnectionStatuses(); vi.clearAllMocks(); document.body.innerHTML = '' })

const mountStatus = async (props = {}) => {
  const w = mount(WfConnectionStatus, { props: { connectionRef: 'JIRA_GET_ISSUE', ...props } })
  await flushPromises()
  return w
}

describe('WfConnectionStatus', () => {
  it('connected: names the account, no button', async () => {
    server.JIRA_GET_ISSUE = status('connected')
    const w = await mountStatus()
    expect(w.text()).toContain('Jira: connected as Sajid.')
    expect(w.find('button').exists()).toBe(false)
  })

  it("not connected: Connect opens the service's own sign-in, then the status is read again and says connected", async () => {
    const w = await mountStatus()
    expect(w.text()).toContain('Jira is not connected.')
    const button = w.get('button')
    expect(button.text()).toBe('Connect Jira')
    await button.trigger('click')
    await flushPromises()
    expect(runOAuthPopup).toHaveBeenCalledTimes(1)
    expect(runOAuthPopup.mock.calls[0][1]).toMatchObject({ name: 'oauth_popup', messageTypes: ['oauth_result'] })
    expect(api.startOAuth).toHaveBeenCalledWith(7)
    expect(api.getWorkflowConnections).toHaveBeenCalledTimes(2)              // read, then read again after the sign-in
    expect(w.text()).toContain('Jira: connected as Sajid.')
    expect(w.find('button').exists()).toBe(false)
    expect(w.emitted('connected')).toEqual([['JIRA_GET_ISSUE']])
  })

  it('a sign-in that fails says why, with the Connectors page; a cancelled one says nothing', async () => {
    popupResult = { ok: false, status: 'error', error: 'Could not start the Jira sign-in.' }
    const w = await mountStatus()
    await w.get('button').trigger('click')
    await flushPromises()
    expect(w.get('[role="alert"]').text()).toContain('Could not start the Jira sign-in.')
    expect(w.get('[role="alert"] a').attributes('href')).toBe('/dashboard/connectors')
    popupResult = { ok: false, status: 'cancelled' }
    await w.get('button').trigger('click')
    await flushPromises()
    expect(w.find('[role="alert"]').exists()).toBe(false)
    expect(w.emitted('connected')).toBeUndefined()
  })

  it('reconnect: says so and offers Reconnect', async () => {
    server.JIRA_GET_ISSUE = status('reconnect')
    const w = await mountStatus()
    expect(w.text()).toContain('Reconnect Jira: its sign-in expired or was revoked')
    expect(w.get('button').text()).toBe('Reconnect Jira')
  })

  it('a key app links to the Connectors page and can be checked again', async () => {
    server.JIRA_GET_ISSUE = status('not_connected', { connect: { service_id: 7, auth: 'key' }, message: 'Jira is not connected. Add its key on the Connectors page.' })
    const w = await mountStatus()
    const link = w.get('a')
    expect(link.attributes('href')).toBe('/dashboard/connectors')
    expect(link.attributes('target')).toBe('_blank')
    server.JIRA_GET_ISSUE = status('connected')
    await w.get('button').trigger('click')                                     // Check again
    await flushPromises()
    expect(w.text()).toContain('Jira: connected as Sajid.')
  })

  it('shows nothing for an app with nothing to connect or a tool that is not one of the apps', async () => {
    server.TEXT_COUNT = { app: { key: 'builtin.text', name: 'Text', kind: 'builtin' }, state: 'none', connect: null, message: '' }
    expect((await mountStatus({ connectionRef: 'TEXT_COUNT' })).html()).not.toContain('wfc')
    server.NOPE = { app: null, state: 'unknown', connect: null, message: '' }
    expect((await mountStatus({ connectionRef: 'NOPE' })).html()).not.toContain('wfc')
  })

  it('read only: the button is there but cannot be pressed', async () => {
    const w = await mountStatus({ readOnly: true })
    expect(w.get('button').attributes('disabled')).toBeDefined()
  })
})

describe('the card mark', () => {
  it('marks a step whose app is not connected, with its reason; nothing once connected', async () => {
    await C.loadConnections(['JIRA_GET_ISSUE'])
    const w = mount(WfConnectionMark, { props: { type: 'action.tool', data: { tool: 'jira_get_issue' } } })
    expect(w.get('[role="img"]').attributes('aria-label')).toBe('Jira is not connected. Connect it to use it in this workflow.')
    server.JIRA_GET_ISSUE = status('connected')
    await C.refreshConnections()
    await flushPromises()
    expect(w.find('[role="img"]').exists()).toBe(false)
  })
})

describe('the missing-inputs dialog', () => {
  it('a step whose app is not connected shows the app and Connect; a connect there says connected', async () => {
    const nodes = [{ id: 'j', type: 'action.tool', data: { tool: 'JIRA_GET_ISSUE', label: 'Read the issue' } }]
    const errors = [{ node_id: 'j', path: 'nodes.j.data.tool', code: 'app.not_connected', message: "The step 'Read the issue' uses Jira, which is not connected for you in this workspace. Connect Jira, then run again.", service_id: 7, app: 'remote.7', app_name: 'Jira', app_kind: 'service', auth: 'oauth' }]
    const w = mount(WfMissingInputs, { attachTo: document.body, props: { open: true, nodes, errors } })
    await flushPromises()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('Some apps are not connected')
    expect(dialog.textContent).toContain('One step needs its app connected')
    const row = dialog.querySelector('li')
    expect(row.textContent).toContain('Jira')
    const connect = [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Connect Jira')
    expect(connect).toBeTruthy()
    connect.click()
    await flushPromises()
    expect(api.startOAuth).toHaveBeenCalledWith(7)
    expect(row.textContent).toContain('Jira: connected as Sajid.')
    w.unmount()
  })

  it('inputs and connections together', async () => {
    const nodes = [{ id: 'j', type: 'action.tool', data: { tool: 'JIRA_GET_ISSUE', label: 'Read' } }]
    const errors = [
      { node_id: 'j', path: 'p', code: 'tool.missing_input', input: 'path.issueIdOrKey', message: 'needs the key' },
      { node_id: 'j', path: 'p', code: 'app.reconnect', message: 'Reconnect Jira', app: 'remote.7', app_name: 'Jira' },
    ]
    const w = mount(WfMissingInputs, { attachTo: document.body, props: { open: true, nodes, errors } })
    await flushPromises()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('Some steps need inputs or a connection')
    expect(dialog.querySelector('ul').getAttribute('aria-label')).toBe('1 missing input, 1 app not connected')
    w.unmount()
  })
})
