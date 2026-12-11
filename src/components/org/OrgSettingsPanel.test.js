// @vitest-environment jsdom
// ADM-1534: the organization's settings on the organization page.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
const tenancy = vi.hoisted(() => ({ getOrg: vi.fn(), updateOrg: vi.fn(), deleteOrg: vi.fn() }))
const confirmFn = vi.hoisted(() => vi.fn())
// The real lazyComponent's loading/error wrapper is tested in utils/lazyComponent.test.js; here the child loads as a plain async component.
vi.mock('../../utils/lazyComponent', async () => { const { defineAsyncComponent } = await import('vue'); return { lazyComponent: (loader) => defineAsyncComponent(() => loader().then((m) => m.default)) } })
vi.mock('../../services/tenancyApi', () => ({ default: tenancy }))
const notifyFn = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('../../composables/useNotify', () => ({ notify: notifyFn }))
vi.mock('../../composables/useConfirm', () => ({ confirm: confirmFn }))
vi.mock('./OrgSsoSettings.vue', () => ({ default: { props: ['orgSlug'], template: '<div data-test="sso-stub">{{ orgSlug }}</div>' } }))
import OrgSettingsPanel from './OrgSettingsPanel.vue'

let wrapper
async function render(myRole) {
  tenancy.getOrg.mockResolvedValue({ data: { id: '00000000-0000-4000-8000-000000000009', name: 'Test team', slug: 'test-team', my_role: myRole } })
  wrapper = mount(OrgSettingsPanel, { props: { orgSlug: 'test-team' } })
  await flushPromises(); await flushPromises()
  return wrapper
}
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks() })

describe('OrgSettingsPanel', () => {
  it('an owner renames the organization, sees single sign-on, and deletes it after confirming', async () => {
    const w = await render('owner')
    expect(tenancy.getOrg).toHaveBeenCalledWith('test-team')
    expect(w.get('[data-test="sso-stub"]').text()).toBe('test-team')
    await w.get('[data-test="org-name"]').setValue('Renamed team')
    await w.get('[data-test="org-slug"]').setValue('renamed-team')
    tenancy.updateOrg.mockResolvedValue({ data: { name: 'Renamed team', slug: 'renamed-team', my_role: 'owner' } })
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(tenancy.updateOrg).toHaveBeenCalledWith('test-team', { name: 'Renamed team', slug: 'renamed-team' })
    expect(w.emitted('saved')[0][0]).toEqual({ name: 'Renamed team', slug: 'renamed-team' })

    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    confirmFn.mockResolvedValue(true)
    tenancy.deleteOrg.mockResolvedValue({})
    await w.get('[data-test="org-delete"]').trigger('click')
    await flushPromises()
    expect(tenancy.deleteOrg).toHaveBeenCalledWith('renamed-team')    // the address name it has now
    expect(assign).toHaveBeenCalledWith('/dashboard')
    vi.unstubAllGlobals()
  })

  it('a cancelled confirmation deletes nothing', async () => {
    const w = await render('owner')
    confirmFn.mockResolvedValue(false)
    await w.get('[data-test="org-delete"]').trigger('click')
    await flushPromises()
    expect(tenancy.deleteOrg).not.toHaveBeenCalled()
  })

  it('an admin edits and sees single sign-on, but has no danger zone', async () => {
    const w = await render('admin')
    expect(w.find('[data-test="org-save"]').exists()).toBe(true)
    expect(w.find('[data-test="org-security"]').exists()).toBe(true)
    expect(w.find('[data-test="org-danger"]').exists()).toBe(false)
  })

  it.each(['member', 'viewer', 'billing'])('a %s reads the settings and gets no admin control', async (role) => {
    const w = await render(role)
    expect(w.get('[data-test="org-name"]').attributes('readonly')).toBeDefined()
    expect(w.find('[data-test="org-save"]').exists()).toBe(false)
    expect(w.find('[data-test="org-security"]').exists()).toBe(false)
    expect(w.find('[data-test="org-danger"]').exists()).toBe(false)
    expect(w.get('[data-test="settings-readonly"]').text()).toContain(`You are a ${role}`)
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(tenancy.updateOrg).not.toHaveBeenCalled()
  })

  it('a failed load shows the error and no form to save', async () => {
    tenancy.getOrg.mockRejectedValue({ response: { status: 403, data: { error: 'not_a_member' } } })
    wrapper = mount(OrgSettingsPanel, { props: { orgSlug: 'test-team' } })
    await flushPromises(); await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBe('not_a_member')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.find('[data-test="org-danger"]').exists()).toBe(false)
  })

  it('a failed save says so and reports nothing saved', async () => {
    const w = await render('owner')
    await w.get('[data-test="org-name"]').setValue('Renamed team')
    tenancy.updateOrg.mockRejectedValue({ response: { status: 400, data: { slug: ['That address name is taken.'] } } })
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(notifyFn.error).toHaveBeenCalledWith('That address name is taken.')
    expect(notifyFn.success).not.toHaveBeenCalled()
    expect(w.emitted('saved')).toBeUndefined()
  })
})
