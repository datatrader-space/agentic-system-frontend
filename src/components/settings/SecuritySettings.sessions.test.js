// @vitest-environment jsdom
// ADM-1488: "Where you're signed in" lists the account's sessions and signs out one of them.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

const api = vi.hoisted(() => ({
  twofaStatus: vi.fn(async () => ({ data: { enabled: false, recovery_codes_remaining: 0 } })),
  getCurrentUser: vi.fn(async () => ({ data: {} })),
  listSignedInSessions: vi.fn(),
  signOutSession: vi.fn(async () => ({ data: { success: true } })),
  getAadmlMcpConnections: vi.fn(async () => ({ data: { connections: [] } })),
}))
const confirm = vi.hoisted(() => vi.fn(async () => true))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('../../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/composables/useConfirm', () => ({ confirm }))

import SecuritySettings from './SecuritySettings.vue'

const now = new Date().toISOString()
const LAPTOP = { id: 'a', browser: 'Chrome', os: 'Windows', device_type: 'desktop', ip_address: '203.0.113.4',
  sign_in_method: 'password', signed_in_at: now, last_active_at: now, current: true }
const PHONE = { id: 'b', browser: 'Safari', os: 'iOS', device_type: 'mobile', ip_address: '198.51.100.7',
  sign_in_method: 'google', signed_in_at: now, last_active_at: now, current: false }

const mountIt = () => mount(SecuritySettings, { global: { stubs: { 'router-link': { template: '<a><slot /></a>' } } } })

describe('SecuritySettings — where you are signed in', () => {
  beforeEach(() => { vi.clearAllMocks(); confirm.mockResolvedValue(true) })

  it('counts and lists the sessions, this device marked and without a sign-out button', async () => {
    api.listSignedInSessions.mockResolvedValue({ data: { sessions: [LAPTOP, PHONE], count: 2 } })
    const w = mountIt()
    await flushPromises()
    expect(w.text()).toContain('Signed in on 2 devices')
    const rows = w.findAll('.sess-row')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('Chrome on Windows')
    expect(rows[0].text()).toContain('This device')
    expect(rows[0].find('button').exists()).toBe(false)
    expect(rows[1].text()).toContain('Safari on iOS')
    expect(rows[1].text()).toContain('with Google')
    expect(rows[1].find('button').attributes('aria-label')).toBe('Sign out Safari on iOS')
    w.unmount()
  })

  it('signs out one session after the confirmation and drops it from the list', async () => {
    api.listSignedInSessions.mockResolvedValue({ data: { sessions: [LAPTOP, PHONE], count: 2 } })
    const w = mountIt()
    await flushPromises()
    await w.findAll('.sess-row')[1].find('button').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalled()
    expect(api.signOutSession).toHaveBeenCalledWith('b')
    expect(w.findAll('.sess-row')).toHaveLength(1)
    expect(w.text()).toContain('Signed in on this device only')
    w.unmount()
  })

  it('does nothing when the confirmation is cancelled', async () => {
    confirm.mockResolvedValue(false)
    api.listSignedInSessions.mockResolvedValue({ data: { sessions: [LAPTOP, PHONE], count: 2 } })
    const w = mountIt()
    await flushPromises()
    await w.findAll('.sess-row')[1].find('button').trigger('click')
    await flushPromises()
    expect(api.signOutSession).not.toHaveBeenCalled()
    expect(w.findAll('.sess-row')).toHaveLength(2)
    w.unmount()
  })

  it('shows an error with Retry when the list cannot be read', async () => {
    api.listSignedInSessions.mockRejectedValueOnce(new Error('500'))
    const w = mountIt()
    await flushPromises()
    expect(w.text()).toContain("Couldn't load your sessions")
    api.listSignedInSessions.mockResolvedValueOnce({ data: { sessions: [LAPTOP], count: 1 } })
    await w.find('.load-error__retry').trigger('click')
    await flushPromises()
    expect(w.findAll('.sess-row')).toHaveLength(1)
    w.unmount()
  })

  it("gives the password manager the account's username, so it never fills the Settings search box", async () => {
    api.listSignedInSessions.mockResolvedValue({ data: { sessions: [LAPTOP], count: 1 } })
    const w = mount(SecuritySettings, { global: {
      stubs: { 'router-link': { template: '<a><slot /></a>' } },
      provide: { currentUser: ref({ email: 'person@example.com', username: 'person' }) },
    } })
    await flushPromises()
    const u = w.find('input[autocomplete="username"]')
    expect(u.exists()).toBe(true)
    expect(u.element.value).toBe('person@example.com')
    expect(u.attributes('hidden')).toBeDefined()
    // The username field comes before every password field, so the browser pairs them with it.
    const inputs = w.findAll('input').map(i => i.attributes('autocomplete'))
    expect(inputs.indexOf('username')).toBeLessThan(inputs.indexOf('current-password'))
    w.unmount()
  })

  it('counts only the connected apps that are still active', async () => {
    api.listSignedInSessions.mockResolvedValue({ data: { sessions: [LAPTOP], count: 1 } })
    api.getAadmlMcpConnections.mockResolvedValueOnce({ data: { connections: [{ is_active: true }, { is_active: false }] } })
    const w = mountIt()
    await flushPromises()
    expect(w.find('.apps-line').text()).toContain('1 app connected')
    w.unmount()
  })
})
