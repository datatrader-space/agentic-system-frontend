// @vitest-environment jsdom
// ADM-1534: one workspace's detail inside the organization page.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
const tenancy = vi.hoisted(() => ({
  getWorkspace: vi.fn(), getWSActivity: vi.fn(), updateWorkspace: vi.fn(),
  listWSAgents: vi.fn(), linkWSAgent: vi.fn(), unlinkWSAgent: vi.fn(),
  listWSServices: vi.fn(), linkWSService: vi.fn(), unlinkWSService: vi.fn(),
  listWSMCP: vi.fn(), linkWSMCP: vi.fn(), unlinkWSMCP: vi.fn(),
}))
const api = vi.hoisted(() => ({ getOrgAgentPolicy: vi.fn() }))
const creds = vi.hoisted(() => ({ listGlobal: vi.fn(), deleteWorkspaceCredential: vi.fn() }))
const confirmFn = vi.hoisted(() => vi.fn())
// The real lazyComponent's loading/error wrapper is tested in utils/lazyComponent.test.js; here the child loads as a plain async component.
vi.mock('../../utils/lazyComponent', async () => { const { defineAsyncComponent } = await import('vue'); return { lazyComponent: (loader) => defineAsyncComponent(() => loader().then((m) => m.default)) } })
vi.mock('../../services/tenancyApi', () => ({ default: tenancy }))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('../../services/toolsApi', () => ({ credentialsApi: creds }))
vi.mock('../../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../../composables/useConfirm', () => ({ confirm: confirmFn }))
// ADM-1557: the workspace uses the shared limits editor, capped by the platform's and the organization's limits.
vi.mock('../policy/LlmLimitsEditor.vue', () => ({ default: {
  props: ['modelValue', 'absolute', 'layers', 'errors', 'disabled'], emits: ['update:modelValue'],
  template: '<button data-test="llm-stub" :data-layers="JSON.stringify(layers)" :disabled="disabled" @click="$emit(\'update:modelValue\', { ...modelValue, max_images_per_turn: 2 })">{{ absolute.max_input_tokens }}</button>' } }))
import OrgWorkspaceDetail from './OrgWorkspaceDetail.vue'

const WS = '00000000-0000-4000-8000-000000000021'          // the workspace opened
const ACTIVE = '00000000-0000-4000-8000-000000000022'      // the workspace the person works in
const OWN_AGENT = '00000000-0000-4000-8000-000000000041'
const SHARED_AGENT = '00000000-0000-4000-8000-000000000042'
const SOURCE_AGENT = '00000000-0000-4000-8000-000000000043'
const SHARE = '00000000-0000-4000-8000-000000000051'
const CRED = '00000000-0000-4000-8000-000000000061'
const ROW = { id: WS, name: 'Research', slug: 'research', members: 3 }

function mockApis() {
  tenancy.getWorkspace.mockResolvedValue({ data: { id: WS, name: 'Research', slug: 'research', llm_policy: { max_input_tokens: 1000 }, created_at: '2026-11-01T00:00:00Z', member_count: 3 } })
  tenancy.getWSActivity.mockResolvedValue({ data: [{ id: 'e1', created_at: '2026-12-09T10:00:00Z', username: 'olivia', action: 'agent_created', outcome: 'allowed' }] })
  tenancy.listWSAgents.mockImplementation((org, ws) => Promise.resolve({ data: ws === 'research'
    ? [{ id: OWN_AGENT, name: 'Own agent', share_id: null, shared_from: null },
       { id: SHARED_AGENT, name: 'Shared agent', share_id: SHARE, shared_from: { workspace_id: ACTIVE, workspace_name: 'Default' } }]
    : [{ id: SOURCE_AGENT, name: 'Source agent', share_id: null }, { id: SHARED_AGENT, name: 'Shared agent', share_id: null },
       { id: '00000000-0000-4000-8000-000000000044', name: 'Came from elsewhere', share_id: '00000000-0000-4000-8000-000000000052' }] }))
  tenancy.listWSServices.mockResolvedValue({ data: [] })
  tenancy.listWSMCP.mockResolvedValue({ data: [] })
  api.getOrgAgentPolicy.mockResolvedValue({ data: { llm_policy_absolute: { max_input_tokens: 500000 },
    platform_llm_policy: { max_input_tokens: 200000 }, llm_policy: { max_input_tokens: 150000 } } })
  creds.listGlobal.mockResolvedValue({ data: { credentials: [
    { id: CRED, kind: 'workspace', credential_name: 'Team key', service_name: 'Weather', is_valid: true, can_manage: true },
    { id: '00000000-0000-4000-8000-000000000062', kind: 'personal', credential_name: 'My key', service_name: 'Weather', can_manage: true },
  ] } })
}

let wrapper
async function render(props = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p(.*)*', component: { template: '<div />' } }] })
  router.push('/'); await router.isReady()
  wrapper = mount(OrgWorkspaceDetail, {
    props: { workspace: ROW, orgSlug: 'test-team', canManage: true, activeWorkspaceId: ACTIVE, activeWorkspaceSlug: 'default', tab: '', ...props },
    attachTo: document.body,
    global: { plugins: [router], stubs: { Icon: { template: '<span />' } } },
  })
  await flushPromises(); await flushPromises()
  return wrapper
}
afterEach(() => { wrapper?.unmount(); document.body.innerHTML = ''; vi.clearAllMocks() })
const calledAnything = () => [...Object.values(tenancy), ...Object.values(api), ...Object.values(creds)].some((fn) => fn.mock.calls.length)

describe('OrgWorkspaceDetail', () => {
  it('a workspace that is not in the list shows "not found" and calls nothing', async () => {
    mockApis()
    const w = await render({ workspace: null, tab: 'settings' })
    expect(w.get('[data-test="ws-not-found"]').text()).toContain('Workspace not found')
    expect(w.find('nav').exists()).toBe(false)
    expect(calledAnything()).toBe(false)
  })

  it('reads the workspace, its own activity and its resources by its ids', async () => {
    mockApis()
    const w = await render()
    expect(tenancy.getWorkspace).toHaveBeenCalledWith(WS)
    expect(tenancy.getWSActivity).toHaveBeenCalledWith(WS, { limit: 20 })
    expect(tenancy.listWSAgents).toHaveBeenCalledWith('test-team', 'research')
    expect(tenancy.listWSServices).toHaveBeenCalledWith('test-team', 'research')
    expect(tenancy.listWSMCP).toHaveBeenCalledWith('test-team', 'research')
    expect(w.get('[data-test="ws-activity"]').text()).toContain('agent created')
    expect(w.find('[data-test="ws-manage-members"]').exists()).toBe(true)
    await w.get('[data-test="ws-manage-members"]').trigger('click')
    expect(w.emitted('manage-members')).toHaveLength(1)
  })

  it("an owner shares the active workspace's own agent in, and stops a share, with the right ids", async () => {
    mockApis()
    const w = await render({ tab: 'agents' })
    expect(w.findAll('[data-test="ws-resource-row"]')).toHaveLength(2)
    await w.get('[data-test="ws-share-open"]').trigger('click')
    await flushPromises()
    expect(tenancy.listWSAgents).toHaveBeenCalledWith('test-team', 'default')
    // Only the active workspace's own rows that are not already here: not the shared-in one, not one already shared.
    const items = [...document.querySelectorAll('[data-test="ws-picker-item"]')]
    expect(items.map((i) => i.value)).toEqual([SOURCE_AGENT])
    items[0].click(); await flushPromises()
    tenancy.linkWSAgent.mockResolvedValue({ data: {} })
    document.querySelector('[data-test="ws-picker-share"]').click(); await flushPromises()
    expect(tenancy.linkWSAgent).toHaveBeenCalledWith('test-team', 'research', { resource_id: SOURCE_AGENT })

    confirmFn.mockResolvedValue(true)
    tenancy.unlinkWSAgent.mockResolvedValue({})
    const unshare = w.findAll('[data-test="ws-unshare"]')
    expect(unshare).toHaveLength(1)                    // only a shared-in row can be un-shared here
    await unshare[0].trigger('click'); await flushPromises()
    expect(tenancy.unlinkWSAgent).toHaveBeenCalledWith('test-team', 'research', SHARE)
  })

  it('an owner renames the workspace, saves its guardrails and asks to delete it', async () => {
    mockApis()
    const w = await render({ tab: 'settings' })
    expect(api.getOrgAgentPolicy).toHaveBeenCalled()
    expect(w.get('[data-test="llm-stub"]').text()).toBe('500000')
    // The limits above the workspace come from the organization's policy: the platform's, then the organization's.
    expect(JSON.parse(w.get('[data-test="llm-stub"]').attributes('data-layers'))).toEqual([
      { label: 'platform', values: { max_input_tokens: 200000 } },
      { label: 'organization', values: { max_input_tokens: 150000 } },
    ])
    expect(w.get('[data-test="llm-stub"]').attributes('disabled')).toBeUndefined()
    await w.get('[data-test="ws-name"]').setValue('Research team')
    tenancy.updateWorkspace.mockResolvedValueOnce({ data: {} })
    await w.get('form').trigger('submit'); await flushPromises()
    expect(tenancy.updateWorkspace).toHaveBeenCalledWith(WS, { name: 'Research team' })
    expect(w.emitted('saved')).toHaveLength(1)

    await w.get('[data-test="llm-stub"]').trigger('click')
    tenancy.updateWorkspace.mockResolvedValueOnce({ data: { llm_policy: { max_input_tokens: 1000, max_images_per_turn: 2 } } })
    await w.get('[data-test="ws-save-llm"]').trigger('click'); await flushPromises()
    expect(tenancy.updateWorkspace).toHaveBeenLastCalledWith(WS, { llm_policy: { max_input_tokens: 1000, max_images_per_turn: 2 } })

    await w.get('[data-test="ws-delete"]').trigger('click')
    expect(w.emitted('delete')).toHaveLength(1)
  })

  it("lists and deletes the active workspace's shared credentials only", async () => {
    mockApis()
    const w = await render({ workspace: { ...ROW, id: ACTIVE, slug: 'default' }, tab: 'credentials' })
    expect(creds.listGlobal).toHaveBeenCalledTimes(1)
    const rows = w.findAll('[data-test="ws-credential-row"]')
    expect(rows).toHaveLength(1)
    expect(rows[0].text()).toContain('Team key')
    confirmFn.mockResolvedValue(true)
    creds.deleteWorkspaceCredential.mockResolvedValue({})
    await w.get('[data-test="ws-credential-delete"]').trigger('click'); await flushPromises()
    expect(creds.deleteWorkspaceCredential).toHaveBeenCalledWith(CRED)
    // The active workspace itself: nothing to share into it from itself.
    expect(w.find('[data-test="ws-share-open"]').exists()).toBe(false)
  })

  it("another workspace's credentials are not read from the active one", async () => {
    mockApis()
    const w = await render({ tab: 'credentials' })
    expect(w.find('[data-test="ws-credentials-other"]').exists()).toBe(true)
    expect(creds.listGlobal).not.toHaveBeenCalled()
  })

  it('a plain member sees no admin control, and the settings address shows the overview', async () => {
    mockApis()
    let w = await render({ canManage: false, tab: 'settings' })
    expect(w.find('[data-test="ws-tab-settings"]').exists()).toBe(false)
    expect(w.find('[data-test="ws-guardrails"]').exists()).toBe(false)
    expect(w.find('[data-test="ws-activity"]').exists()).toBe(true)
    expect(w.find('[data-test="ws-manage-members"]').exists()).toBe(false)
    expect(api.getOrgAgentPolicy).not.toHaveBeenCalled()
    w.unmount()
    w = await render({ canManage: false, tab: 'agents' })
    expect(w.findAll('[data-test="ws-resource-row"]')).toHaveLength(2)
    expect(w.find('[data-test="ws-share-open"]').exists()).toBe(false)
    expect(w.find('[data-test="ws-unshare"]').exists()).toBe(false)
  })

  it('an admin of this workspace who is not an org admin gets Manage members, and nothing else (ADM-1550)', async () => {
    mockApis()
    tenancy.getWorkspace.mockResolvedValue({ data: { id: WS, name: 'Research', slug: 'research', can_manage_members: true } })
    const w = await render({ canManage: false })
    expect(w.find('[data-test="ws-manage-members"]').exists()).toBe(true)
    await w.get('[data-test="ws-manage-members"]').trigger('click')
    expect(w.emitted('manage-members')).toHaveLength(1)
    expect(w.find('[data-test="ws-tab-settings"]').exists()).toBe(false)     // rename, guardrails, delete: org admins
  })

  it("an admin of this workspace renames it and sets its guardrails, but cannot delete it (ADM-1550)", async () => {
    mockApis()
    tenancy.getWorkspace.mockResolvedValue({ data: { id: WS, name: 'Research', slug: 'research', llm_policy: {},
      can_manage_members: true, can_manage_settings: true } })
    tenancy.updateWorkspace.mockResolvedValue({ data: { llm_policy: {} } })
    const w = await render({ canManage: false, tab: 'settings' })
    expect(w.find('[data-test="ws-tab-settings"]').exists()).toBe(true)
    expect(w.find('[data-test="ws-guardrails"]').exists()).toBe(true)
    expect(w.find('[data-test="ws-delete"]').exists()).toBe(false)
    await w.get('[data-test="ws-name"]').setValue('Research 2')
    await w.get('form.oa-form').trigger('submit'); await flushPromises()
    expect(tenancy.updateWorkspace).toHaveBeenCalledWith(WS, { name: 'Research 2' })
  })

  it('the delete warning says everything in the workspace goes, not only its memberships (ADM-1550)', async () => {
    mockApis()
    const w = await render({ tab: 'settings' })
    const text = w.get('.oa-danger-row').text()
    expect(text).toMatch(/agents, chats, runs, files, workflows, schedules and\s+knowledge base/)
    expect(text).not.toContain('Deletes the workspace and its memberships')
  })
  it('an admin turns External writes off for this workspace; it shows on by default (ADM-1591)', async () => {
    mockApis()
    tenancy.updateWorkspace.mockResolvedValue({ data: { allow_external_write: false } })
    const w = await render({ tab: 'settings' })
    const sw = w.get('[data-test="ws-external-writes-switch"]')
    expect(sw.attributes('role')).toBe('switch')
    expect(sw.attributes('aria-checked')).toBe('true')          // no value from the server = on
    await sw.trigger('click'); await flushPromises()
    expect(tenancy.updateWorkspace).toHaveBeenCalledWith(WS, { allow_external_write: false })
    expect(w.get('[data-test="ws-external-writes-switch"]').attributes('aria-checked')).toBe('false')
  })

  it('a workspace that turned External writes off shows off, and a refused save keeps it (ADM-1591)', async () => {
    mockApis()
    tenancy.getWorkspace.mockResolvedValue({ data: { id: WS, name: 'Research', slug: 'research', llm_policy: {},
      allow_external_write: false } })
    tenancy.updateWorkspace.mockRejectedValue({ response: { status: 403, data: { error: 'permission_denied' } } })
    const w = await render({ tab: 'settings' })
    const sw = w.get('[data-test="ws-external-writes-switch"]')
    expect(sw.attributes('aria-checked')).toBe('false')
    await sw.trigger('click'); await flushPromises()
    expect(w.get('[data-test="ws-external-writes-switch"]').attributes('aria-checked')).toBe('false')
  })
})
