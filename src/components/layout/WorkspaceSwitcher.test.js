// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
const state = vi.hoisted(() => ({}))
const actions = vi.hoisted(() => ({ switchWorkspace: vi.fn(), loadMyOrgs: vi.fn(), ensureActiveWorkspace: vi.fn(), push: vi.fn(), createWorkspace: vi.fn(), createOrg: vi.fn() }))
vi.mock('../../composables/useWorkspace', async () => {
  const { ref, computed } = await import('vue')
  Object.assign(state, { activeWorkspace: ref(null), activeOrg: ref(null), myOrgs: ref([]), loading: ref(false), error: ref(null) })
  return { useWorkspace: () => ({ ...state, ...actions, activeWorkspaceName: computed(() => state.activeWorkspace.value?.name || '') }) }
})
vi.mock('vue-router', () => ({ useRouter: () => ({ push: actions.push }) }))
vi.mock('../../services/tenancyApi', () => ({ default: actions }))
vi.mock('../../composables/useNotify', () => ({ notify: { error: vi.fn() } }))
import WorkspaceSwitcher from './WorkspaceSwitcher.vue'
const ORG = '00000000-0000-4000-8000-000000000001'
const WS_DEFAULT = '00000000-0000-4000-8000-000000000010'
const WS_SUPPORT = '00000000-0000-4000-8000-000000000011'
let wrapper
const popup = () => document.querySelector('.ws-dropdown')
const button = label => [...popup().querySelectorAll('button')].find(el => el.textContent.trim().includes(label))
async function render(rect = { left: 16, right: 212, top: 72, bottom: 118, width: 196, height: 46 }, props = {}) {
  wrapper = mount(WorkspaceSwitcher, { props, attachTo: document.body, global: { stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })
  wrapper.element.getBoundingClientRect = () => rect
  await wrapper.get('.ws-trigger').trigger('click')
  await flushPromises()
  return wrapper
}
beforeEach(() => {
  vi.stubGlobal('requestIdleCallback', vi.fn(() => 1))
  state.loading.value = false; state.error.value = null
  state.myOrgs.value = [{ id: ORG, slug: 'example-team', name: 'team-administrator@example.test', is_personal: true, my_role: 'owner', workspaces: [{ id: WS_DEFAULT, name: 'Default', member_count: 1 }, { id: WS_SUPPORT, name: 'Customer support workspace', member_count: 12 }] }]
  // There is always an active workspace (ADM-1418): the personal org's Default here.
  state.activeWorkspace.value = state.myOrgs.value[0].workspaces[0]; state.activeOrg.value = state.myOrgs.value[0]
})
afterEach(() => { wrapper?.unmount(); document.body.innerHTML = ''; vi.clearAllMocks(); vi.unstubAllGlobals() })

describe('workspace switcher popover', () => {
  it("shows the active workspace and its org (the personal org as the person's own), with no Personal mode", async () => {
    const w = await render()
    expect(w.get('.ws-name').text()).toBe('Default')
    expect(w.get('.ws-context').text()).toBe('team-administrator@example.test (your org)')
    expect(w.get('.ws-trigger').attributes('aria-expanded')).toBe('true')
    expect(popup().style.width).toBe('304px')
    expect(popup().querySelector('.ws-org-name').textContent).toBe('team-administrator@example.test')
    expect(popup().querySelector('.ws-personal-badge').textContent).toBe('Your org')
    expect(popup().querySelector('.ws-item--active').textContent).toContain('Default')
    expect(popup().querySelector('.ws-item--active').getAttribute('aria-current')).toBe('true')
    expect(popup().textContent).not.toMatch(/personal mode|no workspace/i)
    expect(actions.switchWorkspace).not.toHaveBeenCalled()
    expect(actions.createWorkspace).not.toHaveBeenCalled()
    expect(actions.createOrg).not.toHaveBeenCalled()
  })

  // ADM-1418 live check (2026-12-08): a member of another person's personal org was told it was "your org".
  it("does not call another person's personal org 'your org' for a member of it", async () => {
    state.myOrgs.value = [{ id: 2, slug: 'someone-else', name: "owner@example.test's Organization", is_personal: true, my_role: 'member', workspaces: [{ id: 20, name: 'Default', member_count: 3 }] }]
    state.activeWorkspace.value = state.myOrgs.value[0].workspaces[0]; state.activeOrg.value = state.myOrgs.value[0]
    const w = await render()
    expect(w.get('.ws-context').text()).toBe("owner@example.test's Organization")
    expect(popup().querySelector('.ws-personal-badge')).toBeNull()
  })

  it('filters workspaces while preserving the original organization and selected workspace', async () => {
    await render()
    const input = popup().querySelector('input')
    input.value = 'customer support'; input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    expect([...popup().querySelectorAll('.ws-org-group .ws-item')]).toHaveLength(1)
    button('Customer support workspace').click()
    await flushPromises()
    // The switch itself reloads into the new workspace (useWorkspace); the router is not used for it.
    expect(actions.switchWorkspace).toHaveBeenCalledWith(state.myOrgs.value[0].workspaces[1], state.myOrgs.value[0], { to: `/dashboard/organization/workspaces/${WS_SUPPORT}` })
    expect(actions.push).not.toHaveBeenCalled()
    expect(popup()).toBeNull()
    expect(state.myOrgs.value[0].workspaces).toHaveLength(2)
  })

  it('supports keyboard selection, Escape focus restoration, and dismissal when focus leaves', async () => {
    const w = await render()
    const input = popup().querySelector('input')
    expect(document.activeElement).toBe(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(button('Default'))
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flushPromises()
    expect(popup()).toBeNull()
    expect(document.activeElement).toBe(w.get('.ws-trigger').element)
    await w.get('.ws-trigger').trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    expect(document.activeElement).toBe(button('Default'))
    const outside = document.createElement('button'); document.body.append(outside); outside.focus()
    await flushPromises()
    expect(popup()).toBeNull()
  })

  it('stays inside the mobile viewport and opens above a low trigger', async () => {
    vi.stubGlobal('innerWidth', 360); vi.stubGlobal('innerHeight', 700)
    await render({ left: 300, right: 344, top: 620, bottom: 666, width: 44, height: 46 })
    expect(popup().style.left).toBe('44px')
    expect(popup().style.bottom).toBe('88px')
    expect(popup().style.top).toBe('')
    expect(popup().style.maxHeight).toBe('560px')
  })

  it('picking the workspace already active does nothing', async () => {
    await render()
    button('Default').click(); await flushPromises()
    expect(actions.switchWorkspace).not.toHaveBeenCalled()
    expect(popup()).toBeNull()
  })

  it('keeps the creation actions, and shows a retry instead of a false empty state on failure', async () => {
    await render()
    expect(popup().querySelector('.ws-footer a').getAttribute('href')).toBe('/dashboard/organization/settings')   // ADM-1534: the organization page
    button('New workspace').click(); await flushPromises()
    expect(document.querySelector('.ws-modal-title').textContent).toBe('New Workspace')
    expect(actions.createWorkspace).not.toHaveBeenCalled()
    document.querySelector('.ws-btn-cancel').click(); await flushPromises()
    state.error.value = 'request failed'
    await wrapper.get('.ws-trigger').trigger('click'); await flushPromises()
    expect(popup().querySelector('[role="alert"]').textContent).toContain('Could not load')
    expect(popup().textContent).not.toContain('Create an organization to get started')
    button('Try again').click(); await flushPromises()
    expect(actions.loadMyOrgs).toHaveBeenCalledOnce()
  })

  it('keeps the main app light and going to the workspace page by default', async () => {
    await render()
    expect(popup().classList.contains('ws-dropdown--dark')).toBe(false)
    button('Customer support workspace').click(); await flushPromises()
    // The switch reloads into the workspace's page through switchWorkspace's `to`, never router.push.
    expect(actions.switchWorkspace).toHaveBeenCalledExactlyOnceWith(state.myOrgs.value[0].workspaces[1], state.myOrgs.value[0], { to: `/dashboard/organization/workspaces/${WS_SUPPORT}` })
    expect(actions.push).not.toHaveBeenCalled()
  })

  it('creates another organization from its name alone and says plainly when the daily limit is reached (ADM-1550)', async () => {
    await render()
    button('New organization').click(); await flushPromises()
    expect(document.querySelector('input[placeholder="acme-corp"]')).toBeNull()        // the server makes the slug
    const name = document.getElementById('ws-new-org-name')
    expect(document.querySelector('label[for="ws-new-org-name"]')).not.toBeNull()
    name.value = 'Second Team'; name.dispatchEvent(new Event('input')); await flushPromises()
    actions.createOrg.mockRejectedValueOnce({ response: { status: 429, data: {} } })
    document.querySelector('.ws-btn-create').click(); await flushPromises()
    expect(actions.createOrg).toHaveBeenCalledExactlyOnceWith({ name: 'Second Team' })
    expect(document.querySelector('.ws-form-error').textContent).toContain('Try again tomorrow')
    expect(document.body.textContent).not.toMatch(/only own one/i)

    const ORG2 = '00000000-0000-4000-8000-000000000002'
    const WS2 = '00000000-0000-4000-8000-000000000020'
    actions.createOrg.mockResolvedValueOnce({ data: { id: ORG2, name: 'Second Team', workspaces: [{ id: WS2, name: 'Default' }] } })
    document.querySelector('.ws-btn-create').click(); await flushPromises()
    expect(actions.switchWorkspace).toHaveBeenCalledWith({ id: WS2, name: 'Default' }, expect.objectContaining({ id: ORG2 }),
      { to: `/dashboard/organization/workspaces/${WS2}` })
  })

  it('in Video Studio, draws the menu and its dialogs dark and keeps the person on the page after a switch (N-1, N-2)', async () => {
    state.activeWorkspace.value = state.myOrgs.value[0].workspaces[0]
    state.activeOrg.value = state.myOrgs.value[0]
    await render(undefined, { tone: 'dark', navigateOnSwitch: false })
    expect(popup().classList.contains('ws-dropdown--dark')).toBe(true)
    button('Customer support workspace').click(); await flushPromises()
    // No `to`: the page the person is on reloads in the new workspace.
    expect(actions.switchWorkspace).toHaveBeenCalledExactlyOnceWith(state.myOrgs.value[0].workspaces[1], state.myOrgs.value[0], {})
    expect(actions.push).not.toHaveBeenCalled()
    await wrapper.get('.ws-trigger').trigger('click'); await flushPromises()
    button('New workspace').click(); await flushPromises()
    expect(document.querySelector('.ws-modal-backdrop').classList.contains('ws-modal-backdrop--dark')).toBe(true)
  })
})
