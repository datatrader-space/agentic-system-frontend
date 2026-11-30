// @vitest-environment jsdom
// Admin -> OpenRouter management (backend ADM-1396, OPENROUTER_ACCOUNT_ADMIN_PLAN.md phase 1 step 1): the management
// key is pasted, checked by the server with OpenRouter before it is kept, and never shown again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  openRouterManagementStatus: vi.fn(), openRouterManagementSaveKey: vi.fn(),
  openRouterManagementTest: vi.fn(), openRouterManagementRemove: vi.fn(),
}))
vi.mock('../../services/api', () => ({ default: api }))
const notifyMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('../../composables/useNotify', () => ({ notify: notifyMock }))
const confirmMock = vi.hoisted(() => vi.fn())
vi.mock('../../composables/useConfirm', () => ({ confirm: confirmMock }))

import AdminOpenRouterManagement from './AdminOpenRouterManagement.vue'

const KEY = 'sk-or-v1-mgmt-never-shown'
const connection = { id: 15, name: 'sajid', is_active: true }
const none = { connection, has_key: false, added_at: null, expires_on: null, checked_at: null, account: '' }
const added = { connection, has_key: true, added_at: '2026-11-30T10:00:00Z', expires_on: '2099-02-28',
  checked_at: '2026-11-30T10:00:00Z', account: 'organization' }
const balance = { total_credits: '25', total_usage: '20.5', balance_usd: '4.5' }
const stubs = { 'router-link': { template: '<a><slot /></a>' } }

let w
beforeEach(() => { vi.clearAllMocks() })
afterEach(() => { w?.unmount() })

describe('OpenRouter management', () => {
  it('adds a key: sends it once, clears the field and shows the balance, never the key', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: none })
    api.openRouterManagementSaveKey.mockResolvedValue({ data: { ...added, balance } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    const input = w.get('[data-test="orm-key-input"]')
    expect(input.attributes('type')).toBe('password')
    expect(w.get('[data-test="orm-save"]').attributes('disabled')).toBeDefined()
    await input.setValue(`  ${KEY} `)
    await w.get('[data-test="orm-expires-input"]').setValue('2099-02-28')
    await w.get('form').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementSaveKey).toHaveBeenCalledWith({ key: KEY, expires_on: '2099-02-28' })
    expect(w.get('[data-test="orm-status"]').text()).toContain('Organization')
    expect(w.get('[data-test="orm-balance"]').text()).toContain('$4.50')
    expect(w.find('[data-test="orm-add"]').exists()).toBe(false)
    expect(w.html()).not.toContain(KEY)
    expect(notifyMock.success).toHaveBeenCalledWith('Management key added.')
  })

  it('says why OpenRouter refused a key, keeps nothing and empties the field', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: none })
    api.openRouterManagementSaveKey.mockRejectedValue({ response: { status: 400, data: { error: 'refused',
      detail: 'OpenRouter refused this key: it is not a management key, it has expired, or it is workspace-scoped and cannot read the account balance.', ...none } } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    await w.get('[data-test="orm-key-input"]').setValue(KEY)
    await w.get('form').trigger('submit'); await flushPromises()
    expect(w.get('[data-test="orm-refusal"]').text()).toContain('not a management key')
    expect(w.get('[data-test="orm-key-input"]').element.value).toBe('')
    expect(w.find('[data-test="orm-status"]').exists()).toBe(false)
  })

  it('replace keeps the old key on screen when the new one is refused', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: added })
    api.openRouterManagementSaveKey.mockRejectedValue({ response: { status: 400, data: { error: 'refused', detail: 'OpenRouter refused this key.', ...added } } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    expect(w.find('[data-test="orm-add"]').exists()).toBe(false)
    await w.get('[data-test="orm-replace"]').trigger('click')
    expect(w.get('#orm-add-title').text()).toBe('Replace the management key')
    await w.get('[data-test="orm-key-input"]').setValue('sk-or-v1-new')
    await w.get('form').trigger('submit'); await flushPromises()
    expect(w.get('[data-test="orm-status"]').text()).toContain('Added')
    expect(w.text()).toContain('OpenRouter refused this key.')
  })

  it('tests the stored key and shows the balance', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: added })
    api.openRouterManagementTest.mockResolvedValue({ data: { ...added, balance } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    await w.get('[data-test="orm-test"]').trigger('click'); await flushPromises()
    expect(api.openRouterManagementTest).toHaveBeenCalled()
    expect(w.get('[data-test="orm-balance"]').text()).toContain('$25.00 bought')
  })

  it('removes only after the in-app confirmation', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: added })
    api.openRouterManagementRemove.mockResolvedValue({ data: none })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    confirmMock.mockResolvedValueOnce(false)
    await w.get('[data-test="orm-remove"]').trigger('click'); await flushPromises()
    expect(api.openRouterManagementRemove).not.toHaveBeenCalled()
    confirmMock.mockResolvedValueOnce(true)
    await w.get('[data-test="orm-remove"]').trigger('click'); await flushPromises()
    expect(api.openRouterManagementRemove).toHaveBeenCalled()
    expect(w.find('[data-test="orm-add"]').exists()).toBe(true)
  })

  it('without an OpenRouter connection, points to Platform APIs', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: { connection: null, has_key: false } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    expect(w.get('[data-test="orm-no-connection"]').text()).toContain('Platform APIs')
    expect(w.find('[data-test="orm-key-input"]').exists()).toBe(false)
  })
})
