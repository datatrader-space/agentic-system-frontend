// @vitest-environment jsdom
// "Connected accounts" shows GitHub from the GitHub service's sign-in in the ACTIVE workspace, never from the account's
// `github_username` (only the retired /api/auth/github/ sign-in wrote it, so a person connected through the Connectors
// page or Let's Code still read "Not connected"). Connect is the service's own sign-in, started inside the click.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

const api = vi.hoisted(() => ({
  twofaStatus: vi.fn(async () => ({ data: { enabled: false } })),
  getCurrentUser: vi.fn(async () => ({ data: {} })),
  listSignedInSessions: vi.fn(async () => ({ data: { sessions: [] } })),
  getAadmlMcpConnections: vi.fn(async () => ({ data: { connections: [] } })),
}))
const gh = vi.hoisted(() => ({ connectGithubService: vi.fn(), githubConnectionStatus: vi.fn() }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('../../composables/useNotify', () => ({ notify }))
vi.mock('@/composables/useGithubConnect', () => gh)

import SecuritySettings from './SecuritySettings.vue'

// The account still carries the old display field: it must NOT decide anything any more.
const mountWith = (user = { username: 'alice', github_username: 'stale-old-login' }) =>
  mount(SecuritySettings, { global: { provide: { currentUser: ref(user) } } })
const statusText = (w) => w.find('[data-test="github-status"]').text()

beforeEach(() => {
  gh.connectGithubService.mockReset()
  gh.githubConnectionStatus.mockReset()
  notify.success.mockReset()
  notify.error.mockReset()
})

describe('SecuritySettings: GitHub in Connected accounts', () => {
  it('shows "Connected as <login>" from the service sign-in, not the account field', async () => {
    gh.githubConnectionStatus.mockResolvedValue({ available: true, connected: true, login: 'octo' })
    const w = mountWith()
    await flushPromises()
    expect(gh.githubConnectionStatus).toHaveBeenCalledWith(api)
    expect(statusText(w)).toBe('Connected as octo')
    expect(w.text()).not.toContain('stale-old-login')
    expect(w.find('[data-test="github-connect"]').exists()).toBe(false)
    w.unmount()
  })

  it('shows "Connected" when no login was recorded', async () => {
    gh.githubConnectionStatus.mockResolvedValue({ available: true, connected: true, login: '' })
    const w = mountWith({ username: 'alice' })
    await flushPromises()
    expect(statusText(w)).toBe('Connected')
    w.unmount()
  })

  it('shows "Not connected" when the active workspace has no sign-in, even if the old account field is set', async () => {
    gh.githubConnectionStatus.mockResolvedValue({ available: true, connected: false, login: '' })
    const w = mountWith()
    await flushPromises()
    expect(statusText(w)).toBe('Not connected')
    expect(w.find('[data-test="github-connect"]').exists()).toBe(true)
    w.unmount()
  })

  it('Connect starts the GitHub service sign-in inside the click, then shows the new state', async () => {
    gh.githubConnectionStatus.mockResolvedValueOnce({ available: true, connected: false, login: '' })
    let finish
    gh.connectGithubService.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    const w = mountWith()
    await flushPromises()

    const before = gh.githubConnectionStatus.mock.calls.length
    w.find('[data-test="github-connect"]').element.click()
    // Synchronously, in the click: nothing (no status or config read) was awaited first, so the popup can open.
    expect(gh.connectGithubService).toHaveBeenCalledTimes(1)
    expect(gh.connectGithubService).toHaveBeenCalledWith(api)
    expect(gh.githubConnectionStatus.mock.calls.length).toBe(before)
    await flushPromises()
    expect(w.find('[data-test="github-connect"]').attributes('disabled')).toBeDefined()

    gh.githubConnectionStatus.mockResolvedValueOnce({ available: true, connected: true, login: 'octo' })
    finish(true)
    await flushPromises()
    expect(statusText(w)).toBe('Connected as octo')
    expect(notify.success).toHaveBeenCalledWith('GitHub connected as octo')
    expect(notify.error).not.toHaveBeenCalled()
    w.unmount()
  })

  it('a failed or cancelled sign-in shows its message and stays "Not connected"', async () => {
    gh.githubConnectionStatus.mockResolvedValue({ available: true, connected: false, login: '' })
    gh.connectGithubService.mockRejectedValue(new Error('GitHub sign-in was cancelled'))
    const w = mountWith()
    await flushPromises()
    await w.find('[data-test="github-connect"]').trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('GitHub sign-in was cancelled')
    expect(notify.success).not.toHaveBeenCalled()
    expect(statusText(w)).toBe('Not connected')
    expect(w.find('[data-test="github-connect"]').attributes('disabled')).toBeUndefined()
    w.unmount()
  })

  it('a status it could not read is said as such, with Retry, never "Not connected"', async () => {
    gh.githubConnectionStatus.mockRejectedValueOnce({ response: { status: 403 } })
    const w = mountWith()
    await flushPromises()
    expect(w.text()).toContain("Couldn't check GitHub")
    expect(w.find('[data-test="github-status"]').exists()).toBe(false)
    expect(w.find('[data-test="github-connect"]').exists()).toBe(false)

    gh.githubConnectionStatus.mockResolvedValueOnce({ available: true, connected: true, login: 'octo' })
    await w.find('.load-error__retry').trigger('click')
    await flushPromises()
    expect(statusText(w)).toBe('Connected as octo')
    w.unmount()
  })

  it('says "Not available" when the platform has no GitHub service, and offers no Connect', async () => {
    gh.githubConnectionStatus.mockResolvedValue({ available: false, connected: false, login: '' })
    const w = mountWith()
    await flushPromises()
    expect(statusText(w)).toBe('Not available')
    expect(w.find('[data-test="github-connect"]').exists()).toBe(false)
    w.unmount()
  })
})
