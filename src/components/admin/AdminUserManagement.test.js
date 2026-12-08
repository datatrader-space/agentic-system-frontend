// @vitest-environment jsdom
// Platform admin user management and the sign-in report (ADM-1451).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import AdminUserCreateDialog from './AdminUserCreateDialog.vue'
import AdminUserManageDialog from './AdminUserManageDialog.vue'
import AdminLoginReport from './AdminLoginReport.vue'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }))
vi.mock('../../services/api', () => ({ default: api }))
// The dialog's body is what is tested; Reka's portal and focus handling are AppDialog's own tests.
const AppDialog = { props: ['open', 'title', 'description', 'size'], template: '<div v-if="open" class="dlg"><h2>{{ title }}</h2><slot /><slot name="footer" /></div>' }
const stubs = { global: { stubs: { AppDialog } } }
let wrapper
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks(); document.body.innerHTML = '' })

const USER = '00000000-0000-4000-8000-000000000007'
const ATTEMPT_1 = '00000000-0000-4000-8000-000000000001'
const ATTEMPT_2 = '00000000-0000-4000-8000-000000000002'

const person = { id: USER, username: 'alex', email: 'alex@example.test', name: 'Alex Doe', is_active: true, email_verified: false, is_staff: false, is_superuser: false, date_joined: '2026-10-01T00:00:00Z', last_login: null }

describe('Create user', () => {
  it('posts the form and reports the created account', async () => {
    api.post.mockResolvedValue({ data: { user: { ...person, username: 'newbie' }, verification_sent: false } })
    wrapper = mount(AdminUserCreateDialog, { props: { open: true }, ...stubs, attachTo: document.body })
    await wrapper.get('input[name=name]').setValue('New Person')
    await wrapper.get('input[name=username]').setValue('newbie')
    await wrapper.get('input[name=email]').setValue('new@example.test')
    await wrapper.get('input[name=password]').setValue('Str0ng-pass-1451')
    await wrapper.get('form').trigger('submit'); await flushPromises()
    expect(api.post).toHaveBeenCalledWith('/admin/users/create/', { name: 'New Person', username: 'newbie', email: 'new@example.test', password: 'Str0ng-pass-1451', email_verified: true, is_staff: false })
    expect(wrapper.emitted('created')[0][0].user.username).toBe('newbie')
    expect(wrapper.emitted('update:open').at(-1)).toEqual([false])
  })
  it('shows the server refusal and does not close', async () => {
    api.post.mockRejectedValue({ response: { data: { error: 'An account with this email already exists.', field: 'email' } } })
    wrapper = mount(AdminUserCreateDialog, { props: { open: true }, ...stubs, attachTo: document.body })
    for (const [n, v] of [['name', 'A'], ['username', 'a'], ['email', 'a@example.test'], ['password', 'x']]) await wrapper.get(`input[name=${n}]`).setValue(v)
    await wrapper.get('form').trigger('submit'); await flushPromises()
    expect(wrapper.get('[role=alert]').text()).toContain('already exists')
    expect(wrapper.emitted('created')).toBeUndefined()
  })
  it('refuses an empty form without calling the server', async () => {
    wrapper = mount(AdminUserCreateDialog, { props: { open: true }, ...stubs, attachTo: document.body })
    await wrapper.get('form').trigger('submit'); await flushPromises()
    expect(api.post).not.toHaveBeenCalled()
    expect(wrapper.get('[role=alert]').text()).toContain('Fill in')
  })
})

describe('Manage user', () => {
  function render(user = person) { return mount(AdminUserManageDialog, { props: { open: true, user }, ...stubs }) }
  it('shows status and verification, and disables the account', async () => {
    api.patch.mockResolvedValue({ data: { user: { ...person, is_active: false } } })
    wrapper = render()
    expect(wrapper.text()).toContain('Active')
    expect(wrapper.text()).toContain('Not verified')
    await wrapper.get('[data-act=active]').trigger('click'); await flushPromises()
    expect(api.patch).toHaveBeenCalledWith(`/admin/users/${USER}/account/`, { is_active: false })
    expect(wrapper.emitted('changed')[0][0].is_active).toBe(false)
  })
  it('marks verified and resends verification', async () => {
    api.patch.mockResolvedValue({ data: { user: { ...person, email_verified: true } } })
    api.post.mockResolvedValue({ data: { sent: true } })
    wrapper = render()
    await wrapper.get('[data-act=verified]').trigger('click'); await flushPromises()
    expect(api.patch).toHaveBeenCalledWith(`/admin/users/${USER}/account/`, { email_verified: true })
    await wrapper.get('[data-act=resend]').trigger('click'); await flushPromises()
    expect(api.post).toHaveBeenCalledWith(`/admin/users/${USER}/resend-verification/`)
    expect(wrapper.get('[role=status]').text()).toContain('Verification email sent')
  })
  it('deletes only after the username is typed', async () => {
    api.post.mockResolvedValue({ data: { deleted: true } })
    wrapper = render()
    const del = wrapper.findAll('button').find(b => b.text() === 'Delete user')
    expect(del.attributes('disabled')).toBeDefined()
    await wrapper.get('input[name=confirm-delete]').setValue('alex')
    expect(del.attributes('disabled')).toBeUndefined()
    await del.element.form.dispatchEvent(new Event('submit')); await flushPromises()
    expect(api.post).toHaveBeenCalledWith(`/admin/users/${USER}/delete/`, { confirm: 'alex' })
    expect(wrapper.emitted('deleted')).toHaveLength(1)
  })
  it('shows a refusal from the server (self-protection)', async () => {
    api.patch.mockRejectedValue({ response: { data: { error: 'You cannot disable your own account.' } } })
    wrapper = render()
    await wrapper.get('[data-act=active]').trigger('click'); await flushPromises()
    expect(wrapper.get('[role=alert]').text()).toBe('You cannot disable your own account.')
    expect(wrapper.emitted('changed')).toBeUndefined()
  })
  it('sets a password', async () => {
    api.post.mockResolvedValue({ data: { updated: true } })
    wrapper = render()
    await wrapper.get('input[name=new-password]').setValue('Str0ng-pass-1451')
    await wrapper.get('input[name=new-password]').element.form.dispatchEvent(new Event('submit')); await flushPromises()
    expect(api.post).toHaveBeenCalledWith(`/admin/users/${USER}/password/`, { password: 'Str0ng-pass-1451' })
  })
})

describe('Sign-in report', () => {
  const report = { summary: { total: 2, successful: 1, failed: 1, by_reason: [{ reason: 'wrong_password', label: 'Wrong password', count: 1 }] }, total: 2, attempts: [
    { id: ATTEMPT_2, created_at: '2026-12-03T10:00:00Z', identifier: 'alex', username: 'alex', ip_address: '10.0.0.1', user_agent: 'Firefox', success: false, reason: 'wrong_password', reason_label: 'Wrong password' },
    { id: ATTEMPT_1, created_at: '2026-12-03T09:00:00Z', identifier: 'alex', username: 'alex', ip_address: '10.0.0.1', user_agent: 'Firefox', success: true, reason: '', reason_label: '' },
  ] }
  it('lists attempts with result and reason, and filters by a reason chip', async () => {
    api.get.mockResolvedValue({ data: report })
    wrapper = mount(AdminLoginReport)
    await flushPromises()
    expect(api.get).toHaveBeenCalledWith('/admin/login-attempts/', { params: { days: 7, result: 'all', limit: 50, offset: 0 }, noCache: true })
    const text = wrapper.get('tbody').text()
    expect(text).toContain('Wrong password')
    expect(text).toContain('Success')
    await wrapper.get('.lr-chip.reason').trigger('click'); await flushPromises()
    expect(api.get).toHaveBeenLastCalledWith('/admin/login-attempts/', { params: { days: 7, result: 'failed', reason: 'wrong_password', limit: 50, offset: 0 }, noCache: true })
  })
  it('shows a retry when the report fails', async () => {
    api.get.mockRejectedValueOnce(new Error('500')).mockResolvedValue({ data: report })
    wrapper = mount(AdminLoginReport)
    await flushPromises()
    expect(wrapper.get('[role=alert]').text()).toContain('Could not load the sign-in report')
    await wrapper.get('[role=alert] button').trigger('click'); await flushPromises()
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
  })
  it('opens the report for one account', async () => {
    api.get.mockResolvedValue({ data: report })
    wrapper = mount(AdminLoginReport)
    await flushPromises()
    wrapper.vm.showFor('alex'); await flushPromises()
    expect(api.get).toHaveBeenLastCalledWith('/admin/login-attempts/', { params: { days: 7, result: 'all', search: 'alex', limit: 50, offset: 0 }, noCache: true })
  })
})
